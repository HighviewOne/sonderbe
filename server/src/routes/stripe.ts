import { Router } from 'express'
import Stripe from 'stripe'
import { supabaseAdmin } from '../config.js'
import { requireAuth, invalidateRoleCache } from '../middleware/auth.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import type { AuthenticatedRequest } from '../types.js'
import { endedAtFor } from '../access.js'
import { closeCasesOfEnded } from '../cases.js'

const router = Router()

// Billing period columns for a subscription. Since API version 2025-03-31 the dates are on the
// subscription's items. Webhook events use the endpoint's own API version, so an older endpoint may
// still send them on the subscription itself. The dates are informational: if both are missing, leave
// the columns alone rather than fail and lock out someone who paid.
function periodColumns(subscription: Stripe.Subscription): { current_period_start?: string; current_period_end?: string } {
  const legacy = subscription as unknown as { current_period_start?: number; current_period_end?: number }
  const item = subscription.items?.data?.[0]
  const start = item?.current_period_start ?? legacy.current_period_start
  const end = item?.current_period_end ?? legacy.current_period_end
  if (!start || !end) {
    console.error(`Stripe subscription ${subscription.id} has no billing period dates`)
    return {}
  }
  return {
    current_period_start: new Date(start * 1000).toISOString(),
    current_period_end: new Date(end * 1000).toISOString()
  }
}

// Our status for a Stripe one. 'unpaid' = Stripe stopped retrying: treat as ended. 'incomplete' /
// 'incomplete_expired' = the first payment never went through: 'inactive' (never had access).
function statusOf(subscription: Stripe.Subscription) {
  const s = subscription.status
  return s === 'active' || s === 'past_due' || s === 'trialing' ? s
    : s === 'canceled' || s === 'unpaid' ? 'canceled' : 'inactive'
}
const LIVE = ['active', 'trialing', 'past_due']
const isLive = (subscription: Stripe.Subscription) => LIVE.includes(statusOf(subscription))

// The customer's subscription that still counts, if any: paid ones before one with a failed payment
async function liveSubscription(customerId: string, exceptId?: string): Promise<Stripe.Subscription | undefined> {
  const { data } = await getStripe().subscriptions.list({ customer: customerId, status: 'all', limit: 100 })
  return data.filter(s => s.id !== exceptId && isLive(s))
    .sort((a, b) => LIVE.indexOf(a.status) - LIVE.indexOf(b.status))[0]
}

// Created lazily so a missing key only breaks Stripe routes, not the whole server
let stripeClient: Stripe | null = null
function getStripe(): Stripe {
  if (!stripeClient) {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY not configured')
    }
    stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY)
  }
  return stripeClient
}

// POST /api/stripe/create-checkout — create Stripe Checkout session
router.post('/create-checkout', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const stripe = getStripe()
  const priceId = process.env.STRIPE_PRICE_ID

  if (!priceId) {
    res.status(500).json({ error: 'Stripe price not configured' })
    return
  }

  // Get or create Stripe customer
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('email, full_name')
    .eq('id', req.userId!)
    .single()

  if (!profile) {
    res.status(404).json({ error: 'Profile not found' })
    return
  }

  // Check for existing subscription record
  const loadExisting = () => supabaseAdmin
    .from('investor_subscriptions')
    .select('stripe_customer_id, status')
    .eq('user_id', req.userId!)
    .maybeSingle()
  const { data: existingSub, error: existingError } = await loadExisting()
  if (existingError) {
    console.error('Failed to load subscription for checkout:', existingError)
    res.status(500).json({ error: 'Failed to start checkout. Please try again.' })
    return
  }
  const alreadySubscribed = () => res.status(409).json({
    error: 'You already have a subscription. If you just paid, wait a minute and refresh this page.',
    code: 'already_subscribed'
  })
  if (existingSub?.status === 'active' || existingSub?.status === 'trialing') {
    alreadySubscribed()
    return
  }

  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim()
  let customerId = existingSub?.stripe_customer_id

  if (!customerId) {
    const customer = await stripe.customers.create({
      email: profile.email,
      name: profile.full_name || undefined,
      metadata: { user_id: req.userId! }
    })
    customerId = customer.id

    // Create subscription record. Without it a payment couldn't be matched to this account, so stop here
    // if it isn't saved
    const { error: saveError } = await supabaseAdmin.from('investor_subscriptions').insert({
      user_id: req.userId!,
      stripe_customer_id: customerId,
      status: 'inactive'
    })
    if (saveError) {
      // 23505 = a second request (double click, other tab) saved one first: use that customer
      const saved = saveError.code === '23505' ? (await loadExisting()).data : null
      if (!saved) {
        console.error('Failed to save Stripe customer:', saveError)
        res.status(500).json({ error: 'Failed to start checkout. Please try again.' })
        return
      }
      customerId = saved.stripe_customer_id as string
    }
  } else {
    // One subscription per professional. Close checkout pages left open in other tabs first, so none can
    // be paid later, then ask Stripe: our own record is behind until its webhook arrives.
    const open = await stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 100 })
    await Promise.all(open.data.map(s => stripe.checkout.sessions.expire(s.id)))
    const live = await liveSubscription(customerId)
    if (live?.status === 'past_due') {
      // Their card failed: they need to update it, not subscribe again
      const portal = await stripe.billingPortal.sessions.create({
        customer: customerId, return_url: `${frontendUrl}/#/investor/subscription`
      })
      res.json({ url: portal.url })
      return
    }
    if (live) {
      alreadySubscribed()
      return
    }
  }

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    payment_method_types: ['card'],
    line_items: [{ price: priceId, quantity: 1 }],
    mode: 'subscription',
    success_url: `${frontendUrl}/#/investor?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${frontendUrl}/#/investor/subscribe`,
    metadata: { user_id: req.userId! }
  })

  res.json({ url: session.url })
}))

// A failed DB write must not be acknowledged: a 500 makes Stripe retry the event (every handler
// below is safe to run twice), where a 200 would lose the change for good.
function orThrow<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`)
  return result
}
async function closeOrThrow(userIds: string[]) {
  if (await closeCasesOfEnded(userIds) === null) throw new Error('Failed to close cases of an ended professional')
}

// POST /api/stripe/webhook — Stripe webhook handler (raw body parsed in index.ts)
router.post('/webhook', asyncHandler(async (req, res) => {
  const stripe = getStripe()
  const sig = req.headers['stripe-signature'] as string

  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    res.status(500).json({ error: 'Webhook secret not configured' })
    return
  }

  let event: Stripe.Event

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error('Webhook signature verification failed:', message)
    res.status(400).json({ error: 'Invalid signature' })
    return
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session
        const userId = session.metadata?.user_id
        const subscriptionId = session.subscription as string

        if (!userId) {
          console.error('Webhook checkout.session.completed missing user_id in metadata')
          break
        }

        if (subscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(subscriptionId)
          if (!isLive(subscription)) {
            // A late or repeated event for a subscription that has ended since
            console.error(`Checkout for subscription ${subscriptionId}, which is ${subscription.status}: ignored`)
            break
          }
          const now = new Date().toISOString()

          // Cases from before an expired subscription stay closed after renewing
          await closeOrThrow([userId])
          // Upsert: they paid, so activate them even if the record from create-checkout is missing
          const activated = await supabaseAdmin
            .from('investor_subscriptions')
            .upsert({
              user_id: userId,
              stripe_customer_id: subscription.customer as string,
              stripe_subscription_id: subscriptionId,
              status: statusOf(subscription),
              ...periodColumns(subscription),
              plan_id: process.env.STRIPE_PRICE_ID,
              past_due_since: subscription.status === 'past_due' ? now : null,
              ended_at: null,
              updated_at: now
            }, { onConflict: 'user_id' })
          if (activated.error?.code === '23503') {
            // The account was deleted: retrying can't help
            console.error(`Checkout ${session.id} paid for an account that no longer exists: ${userId}`)
            break
          }
          orThrow(activated, 'activate subscription')

          // Update user role to investor
          orThrow(await supabaseAdmin
            .from('profiles')
            .update({ role: 'investor', updated_at: new Date().toISOString() })
            .eq('id', userId), 'set professional role')
          invalidateRoleCache(userId)
        }
        break
      }

      case 'customer.subscription.updated': {
        let subscriptionObj = event.data.object as Stripe.Subscription
        const customerId = subscriptionObj.customer as string

        // No row = not one of ours (e.g. another product on the account): nothing to do
        const { data: sub } = orThrow(await supabaseAdmin
          .from('investor_subscriptions')
          .select('user_id, status, stripe_subscription_id, past_due_since, ended_at')
          .eq('stripe_customer_id', customerId)
          .maybeSingle(), 'load subscription')

        if (sub) {
          const linked = sub.stripe_subscription_id
          if (linked && linked !== subscriptionObj.id && (LIVE.includes(sub.status) || !isLive(subscriptionObj))) {
            // About another subscription than the one that gives access. (A live one does take over
            // when the linked one has ended: that's a renewal.)
            break
          }
          // This one ended: if they pay for another, that one gives access from now on
          if (statusOf(subscriptionObj) === 'canceled') {
            subscriptionObj = await liveSubscription(customerId, subscriptionObj.id) ?? subscriptionObj
          }
          const status = statusOf(subscriptionObj)
          const now = new Date().toISOString()

          // Close cases from before an expired subscription, before this update can restore access
          await closeOrThrow([sub.user_id])
          // Dates drive the grace and read-only periods (see access.ts). The professional keeps
          // their account and role; access is decided from these, not by demoting the role.
          orThrow(await supabaseAdmin
            .from('investor_subscriptions')
            .update({
              status,
              stripe_subscription_id: subscriptionObj.id,
              // Only a subscription that has been paid gets period dates; the deleted handler reads an empty
              // start as "never paid" (no read-only period)
              ...(status !== 'inactive' && periodColumns(subscriptionObj)),
              past_due_since: status === 'past_due' ? (sub.past_due_since ?? now) : null,
              // Keep the first end date; an ended subscription's clock never restarts
              ended_at: status === 'canceled' ? endedAtFor(sub.ended_at, sub.past_due_since)
                : status === 'inactive' ? sub.ended_at : null,
              updated_at: now
            })
            .eq('stripe_customer_id', customerId), 'update subscription')
        }
        break
      }

      case 'customer.subscription.deleted': {
        const deletedSub = event.data.object as Stripe.Subscription
        const customerId = deletedSub.customer as string

        const { data: sub } = orThrow(await supabaseAdmin
          .from('investor_subscriptions')
          .select('user_id, status, stripe_subscription_id, ended_at, past_due_since, current_period_start')
          .eq('stripe_customer_id', customerId)
          .maybeSingle(), 'load subscription')

        if (sub && (!sub.stripe_subscription_id || sub.stripe_subscription_id === deletedSub.id)) {
          const now = new Date().toISOString()
          const other = await liveSubscription(customerId, deletedSub.id)
          if (other) {
            // They still pay for another subscription: that one gives access from now on
            orThrow(await supabaseAdmin
              .from('investor_subscriptions')
              .update({
                status: statusOf(other),
                stripe_subscription_id: other.id,
                ...periodColumns(other),
                past_due_since: other.status === 'past_due' ? now : null,
                ended_at: null,
                updated_at: now
              })
              .eq('stripe_customer_id', customerId), 'switch subscription')
            break
          }
          // A subscription that never got a first payment never had access: no read-only period
          const neverPaid = deletedSub.status === 'incomplete_expired'
            || (sub.status === 'inactive' && !sub.ended_at && !sub.current_period_start)
          orThrow(await supabaseAdmin
            .from('investor_subscriptions')
            .update({
              status: 'canceled',
              ended_at: neverPaid ? null : endedAtFor(sub.ended_at, sub.past_due_since),
              past_due_since: null,
              updated_at: now
            })
            .eq('stripe_customer_id', customerId), 'end subscription')
        }
        break
      }
    }
  } catch (err) {
    console.error(`Webhook handler error for ${event.type}:`, err)
    res.status(500).json({ error: 'Webhook handler failed' })
    return
  }

  res.json({ received: true })
}))

// POST /api/stripe/portal — create billing portal session
router.post('/portal', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const stripe = getStripe()
  const { data: sub } = await supabaseAdmin
    .from('investor_subscriptions')
    .select('stripe_customer_id')
    .eq('user_id', req.userId!)
    .single()

  if (!sub?.stripe_customer_id) {
    res.status(404).json({ error: 'No subscription found' })
    return
  }

  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim()

  const session = await stripe.billingPortal.sessions.create({
    customer: sub.stripe_customer_id,
    return_url: `${frontendUrl}/#/investor/subscription`
  })

  res.json({ url: session.url })
}))

export default router
