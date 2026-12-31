// Stands in for api.stripe.com when the backend runs with `npm run dev:test`, so the API tests can cover
// checkout. Only acts when the Stripe key is the placeholder from .env.test.local; a real key is left alone.
// Tests set and read its data at http://127.0.0.1:3199/__state (see tests/api/test_6_checkout_closed_cases.py).
import { createRequire, syncBuiltinESMExports } from 'node:module'
import http from 'node:http'

if (process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_placeholder')) {
  process.env.STRIPE_PRICE_ID ??= 'price_stub'
  const PORT = Number(process.env.STRIPE_STUB_PORT || 3199)
  const https = createRequire(import.meta.url)('node:https')
  const realRequest = https.request
  const state = { subscriptions: {}, sessions: {}, customers: 0, sessionCount: 0 }
  const list = data => ({ object: 'list', data, has_more: false })

  const answer = (method, path, query, body) => {
    const [, , kind, sub, id, action] = path.startsWith('/v1/checkout/') || path.startsWith('/v1/billing_portal/')
      ? path.split('/') : [...path.split('/').slice(0, 3), null, ...path.split('/').slice(3)]
    if (kind === 'customers') return { id: `cus_stub_${Date.now()}_${++state.customers}`, object: 'customer' }
    if (kind === 'subscriptions' && id) return state.subscriptions[id]
    if (kind === 'subscriptions') return list(Object.values(state.subscriptions).filter(s => s.customer === query.get('customer')))
    if (kind === 'billing_portal') return { id: 'bps_stub', object: 'billing_portal.session', url: 'https://stripe.test/portal' }
    if (kind === 'checkout' && sub === 'sessions') {
      if (action === 'expire') return Object.assign(state.sessions[id], { status: 'expired' })
      if (method === 'GET') return list(Object.values(state.sessions).filter(s => s.customer === query.get('customer') && s.status === query.get('status')))
      const cs = `cs_stub_${++state.sessionCount}`
      return state.sessions[cs] = { id: cs, object: 'checkout.session', customer: body.get('customer'), status: 'open', url: `https://stripe.test/${cs}` }
    }
  }

  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', d => { raw += d })
    req.on('end', () => {
      const url = new URL(req.url, 'http://stub')
      if (url.pathname === '/__state' && req.method === 'POST') Object.assign(state.subscriptions, JSON.parse(raw).subscriptions)
      const out = url.pathname === '/__state' ? state : answer(req.method, url.pathname, url.searchParams, new URLSearchParams(raw))
      res.writeHead(out ? 200 : 404, { 'content-type': 'application/json' })
      res.end(JSON.stringify(out ?? { error: { type: 'invalid_request_error', message: `Not in the Stripe stub: ${req.method} ${url.pathname}` } }))
    })
  })
  server.on('error', e => console.error('Stripe stub:', e.message))
  server.listen(PORT, '127.0.0.1')
  server.unref()

  https.request = (options, ...rest) => {
    if (options?.host !== 'api.stripe.com') return realRequest(options, ...rest)
    const req = http.request({ host: '127.0.0.1', port: PORT, path: options.path, method: options.method, headers: options.headers }, ...rest)
    // The SDK waits for the TLS event before sending
    req.once('socket', s => { if (s.connecting) s.once('connect', () => s.emit('secureConnect')) })
    return req
  }
  syncBuiltinESMExports()
}
