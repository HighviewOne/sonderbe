import { Router } from 'express'
import Stripe from 'stripe'
import { supabaseAdmin } from '../config.js'
import { requireAuth, invalidateRoleCache } from '../middleware/auth.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import type { AuthenticatedRequest } from '../types.js'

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
  const { data: existingSub } = await supabaseAdmin
    .from('investor_subscriptions')
    .select('stripe_customer_id')
    .eq('user_id', req.userId!)
    .single()

  let customerId = existingSub?.stripe_customer_id

  if (!customerId) {
    const customer = await stripe.customers.create({
      email: profile.email,
      name: profile.full_name || undefined,
      metadata: { user_id: req.userId! }
    })
    customerId = customer.id

    // Create subscription record
    await supabaseAdmin.from('investor_subscriptions').upsert({
      user_id: req.userId!,
      stripe_customer_id: customerId,
      status: 'inactive'
    })
  }

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173'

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

// Supabase returns errors instead of throwing them. Throwing makes the webhook answer 500, so Stripe
// sends the event again; a 200 would lose the change for good.
function orThrow<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`)
  return result
}

function statusOf(subscription: Stripe.Subscription) {
  return subscription.status === 'active' ? 'active'
    : subscription.status === 'past_due' ? 'past_due'
    : subscription.status === 'trialing' ? 'trialing'
    : subscription.status === 'canceled' ? 'canceled'
    : 'inactive'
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
          const status = statusOf(subscription)
          if (status === 'canceled' || status === 'inactive') {
            // A resend can arrive after the subscription ended: don't give access back
            console.error(`Checkout for subscription ${subscriptionId}, which is ${subscription.status}: ignored`)
            break
          }

          // Upsert: they paid, so activate them even if the record from create-checkout is missing
          const activated = await supabaseAdmin
            .from('investor_subscriptions')
            .upsert({
              user_id: userId,
              stripe_customer_id: subscription.customer as string,
              stripe_subscription_id: subscriptionId,
              status,
              ...periodColumns(subscription),
              plan_id: process.env.STRIPE_PRICE_ID,
              updated_at: new Date().toISOString()
            }, { onConflict: 'user_id' })
          if (activated.error?.code === '23503') {
            // The account was deleted: sending the event again can't help
            console.error(`Checkout ${session.id} paid for an account that no longer exists: ${userId}`)
            break
          }
          orThrow(activated, 'activate subscription')

          // Update user role to investor
          orThrow(await supabaseAdmin
            .from('profiles')
            .update({ role: 'investor', updated_at: new Date().toISOString() })
            .eq('id', userId), 'set investor role')
          invalidateRoleCache(userId)
        }
        break
      }

      case 'customer.subscription.updated': {
        const subscriptionObj = event.data.object as Stripe.Subscription
        const customerId = subscriptionObj.customer as string

        // No row = not one of ours: nothing to do
        const { data: sub } = orThrow(await supabaseAdmin
          .from('investor_subscriptions')
          .select('user_id, stripe_subscription_id')
          .eq('stripe_customer_id', customerId)
          .maybeSingle(), 'load subscription')

        // Skip events about an older subscription than the one that gives access
        if (sub && (!sub.stripe_subscription_id || sub.stripe_subscription_id === subscriptionObj.id)) {
          // The event may be a late resend: save what Stripe says now, not what it said then
          const current = await stripe.subscriptions.retrieve(subscriptionObj.id)
          const status = statusOf(current)

          orThrow(await supabaseAdmin
            .from('investor_subscriptions')
            .update({
              status,
              ...periodColumns(current),
              updated_at: new Date().toISOString()
            })
            .eq('stripe_customer_id', customerId), 'update subscription')

          // If canceled, revert role to client
          if (status === 'canceled') {
            orThrow(await supabaseAdmin
              .from('profiles')
              .update({ role: 'client', updated_at: new Date().toISOString() })
              .eq('id', sub.user_id), 'set client role')
            invalidateRoleCache(sub.user_id)
          }
        }
        break
      }

      case 'customer.subscription.deleted': {
        const deletedSub = event.data.object as Stripe.Subscription
        const customerId = deletedSub.customer as string

        // No row = not one of ours: nothing to do
        const { data: sub } = orThrow(await supabaseAdmin
          .from('investor_subscriptions')
          .select('user_id, stripe_subscription_id')
          .eq('stripe_customer_id', customerId)
          .maybeSingle(), 'load subscription')

        if (sub && (!sub.stripe_subscription_id || sub.stripe_subscription_id === deletedSub.id)) {
          orThrow(await supabaseAdmin
            .from('investor_subscriptions')
            .update({
              status: 'canceled',
              updated_at: new Date().toISOString()
            })
            .eq('stripe_customer_id', customerId), 'cancel subscription')

          orThrow(await supabaseAdmin
            .from('profiles')
            .update({ role: 'client', updated_at: new Date().toISOString() })
            .eq('id', sub.user_id), 'set client role')
          invalidateRoleCache(sub.user_id)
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

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173'

  const session = await stripe.billingPortal.sessions.create({
    customer: sub.stripe_customer_id,
    return_url: `${frontendUrl}/#/investor/subscription`
  })

  res.json({ url: session.url })
}))

export default router
