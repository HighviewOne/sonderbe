import json, os, sys, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
# Runs against the TEST Supabase project + a local backend started with `npm run dev:test`.
# Usage: python3 -I tests/api/<file> [path/to/.env.test.local]   (or: npm run test:api)
ENV_FILE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', '.env.test.local')
env = dict(l.strip().split('=', 1) for l in open(ENV_FILE) if '=' in l and not l.startswith('#'))
if 'gfeeiyjhjapysiqxwiqi' in env['SUPABASE_URL']:
    sys.exit('Refusing to run API tests against the LIVE project')
SB, ANON, SVC = env['SUPABASE_URL'], env['SUPABASE_ANON_KEY'], env['SUPABASE_SERVICE_ROLE_KEY']
API = os.environ.get('API_URL', 'http://localhost:3001/api')
ok = fail = 0
def call(method, url, token=None, body=None, apikey=None, extra=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    if apikey: h['apikey'] = apikey
    if extra: h.update(extra)
    req = urllib.request.Request(url, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or 'null')
    except urllib.error.HTTPError as e:
        t = e.read()
        try: return e.code, json.loads(t or 'null')
        except ValueError: return e.code, {'error': t.decode(errors='replace')[:200]}
def rest(method, path, body=None):
    return call(method, f'{SB}/rest/v1/{path}', SVC, body, apikey=SVC, extra={'Prefer': 'return=representation'})
def login(email):
    return call('POST', f'{SB}/auth/v1/token?grant_type=password', body={'email': email, 'password': 'SonderDemo-2026'}, apikey=ANON)[1]['access_token']
def check(name, cond, extra=''):
    global ok, fail
    if cond: ok += 1; print('PASS', name)
    else: fail += 1; print('FAIL', name, extra)
def uid(email):
    return rest('GET', f'profiles?select=id&email=eq.{email}')[1][0]['id']
ago = lambda d: (datetime.now(timezone.utc) - timedelta(days=d)).isoformat()

import hmac, hashlib, time
from concurrent.futures import ThreadPoolExecutor

# Checkout (through tests/stripe-stub.mjs, which `npm run dev:test` loads) and what a professional sees after
# a case closes. Uses only its own accounts and removes them, so it doesn't disturb the demo data.
SECRET, STUB = env['STRIPE_WEBHOOK_SECRET'], f"http://127.0.0.1:{os.environ.get('STRIPE_STUB_PORT', '3199')}/__state"
RUN = f'{int(time.time())}'
made = []
def account(name, role='investor'):
    email = f't6.{name}.{RUN}@example.com'
    s, u = call('POST', f'{SB}/auth/v1/admin/users', SVC, {'email': email, 'password': 'SonderDemo-2026', 'email_confirm': True}, apikey=SVC)
    if s >= 300: sys.exit(f'Could not create {email}: {u}')
    made.append(u['id'])
    if role != 'client': rest('PATCH', f"profiles?id=eq.{u['id']}", {'role': role})
    return u['id'], login(email)
def stripe_has(*subs):
    call('POST', STUB, body={'subscriptions': {x['id']: x for x in subs}})
def stub():
    return call('GET', STUB)[1]
def sub(id, customer, status):
    now = int(time.time())
    return {'id': id, 'object': 'subscription', 'customer': customer, 'status': status, 'items': {'object': 'list',
            'data': [{'id': 'si_test', 'object': 'subscription_item', 'current_period_start': now, 'current_period_end': now + 30 * 86400}]}}
def webhook(event_type, obj):
    payload = json.dumps({'id': f'evt_test_{time.time_ns()}', 'object': 'event', 'type': event_type, 'data': {'object': obj}}).encode()
    t = int(time.time())
    sig = hmac.new(SECRET.encode(), f'{t}.'.encode() + payload, hashlib.sha256).hexdigest()
    req = urllib.request.Request(f'{API}/stripe/webhook', method='POST', data=payload,
        headers={'Content-Type': 'application/json', 'Stripe-Signature': f't={t},v1={sig}'})
    try:
        with urllib.request.urlopen(req) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
def paid(user_id, subscription):
    return webhook('checkout.session.completed', {'id': 'cs_x', 'object': 'checkout.session', 'subscription': subscription, 'metadata': {'user_id': user_id}})
def row(user_id):
    r = rest('GET', f'investor_subscriptions?select=*&user_id=eq.{user_id}')[1]
    return r[0] if r else None
def checkout(token): return call('POST', f'{API}/stripe/create-checkout', token)
def access(token): return call('GET', f'{API}/account/access', token)[1]['state']

def checkout_tests():
    uid_, tok = account('buyer', 'client')
    with ThreadPoolExecutor(2) as ex: two = list(ex.map(checkout, [tok, tok]))
    cus = row(uid_)['stripe_customer_id']
    ours = [x for x in stub()['sessions'].values() if x['customer'] == cus]
    check('two first checkouts at once: both work and share the saved customer', [s for s, _ in two] == [200, 200] and len(ours) == 2, two)
    s, r = checkout(tok)
    ours = [x for x in stub()['sessions'].values() if x['customer'] == cus]
    check('a new checkout closes the ones left open', s == 200 and [x['status'] for x in ours].count('open') == 1, ours)

    A, B = f'sub_A_{RUN}', f'sub_B_{RUN}'
    stripe_has(sub(A, cus, 'active'))
    s, r = checkout(tok)
    check('paid but webhook not here yet: no second checkout', s == 409 and r['code'] == 'already_subscribed', r)
    check('checkout completed accepted', paid(uid_, A) == 200)
    r = row(uid_)
    check('checkout activates and links the subscription', r['status'] == 'active' and r['stripe_subscription_id'] == A and r['current_period_end'], r)
    check('checkout gives professional access', rest('GET', f'profiles?select=role&id=eq.{uid_}')[1][0]['role'] == 'investor' and access(tok) == 'active')
    s, r = checkout(tok)
    check('already active: no second checkout', s == 409, r)

    # Two paid subscriptions anyway (e.g. made in the Stripe dashboard)
    stripe_has(sub(B, cus, 'active'))
    webhook('customer.subscription.deleted', sub(B, cus, 'canceled'))
    check('cancelling the other subscription keeps access', access(tok) == 'active' and row(uid_)['stripe_subscription_id'] == A)
    stripe_has(sub(A, cus, 'canceled'))
    webhook('customer.subscription.updated', sub(A, cus, 'canceled'))
    r = row(uid_)
    check('linked one cancelled (update), other still paid: switches', r['stripe_subscription_id'] == B and access(tok) == 'active', r)
    stripe_has(sub(A, cus, 'active'), sub(B, cus, 'canceled'))
    webhook('customer.subscription.deleted', sub(B, cus, 'canceled'))
    r = row(uid_)
    check('linked one cancelled (delete), other still paid: switches', r['stripe_subscription_id'] == A and r['ended_at'] is None and access(tok) == 'active', r)
    stripe_has(sub(A, cus, 'canceled'))
    webhook('customer.subscription.deleted', sub(A, cus, 'canceled'))
    r = row(uid_)
    check('last one cancelled: read-only', r['status'] == 'canceled' and access(tok) == 'read_only', r)
    check('repeated checkout event for an ended subscription is ignored', paid(uid_, A) == 200 and access(tok) == 'read_only')

    # Renewing
    C = f'sub_C_{RUN}'
    check('ended: can check out again', checkout(tok)[0] == 200)
    stripe_has(sub(C, cus, 'active'))
    webhook('customer.subscription.updated', sub(C, cus, 'active'))
    r = row(uid_)
    check('renewal takes over from the ended one', r['stripe_subscription_id'] == C and access(tok) == 'active', r)
    stripe_has(sub(C, cus, 'past_due'))
    webhook('customer.subscription.updated', sub(C, cus, 'past_due'))
    check('failed payment: grace', access(tok) == 'grace')
    s, r = checkout(tok)
    check('failed payment: sent to update the card, not to pay twice', s == 200 and r['url'].endswith('/portal'), r)

def recovery_tests():
    uid_, tok = account('norow', 'client')
    S = f'sub_N_{RUN}'
    stripe_has(sub(S, f'cus_norow_{RUN}', 'active'))
    check('paid with no saved record: accepted', paid(uid_, S) == 200)
    r = row(uid_)
    check('paid with no saved record: activated anyway', r and r['status'] == 'active' and r['stripe_customer_id'] == f'cus_norow_{RUN}' and access(tok) == 'active', r)
    check('paid for a deleted account: not retried forever', paid('00000000-0000-4000-8000-000000000000', S) == 200)

def closed_case_tests():
    pro, tok = account('pro'); home, htok = account('home', 'client')
    rest('POST', 'investor_subscriptions', {'user_id': pro, 'stripe_customer_id': f'cus_pro_{RUN}', 'status': 'active'})
    rest('POST', 'checklist_progress', {'user_id': home, 'category_index': 0, 'item_index': 0, 'is_checked': True})
    s, r = rest('POST', 'match_requests', {'homeowner_id': home, 'category': 'real_estate', 'county': 'Los Angeles', 'situation': 'behind',
        'contact_name': 'Closed Case', 'contact_email': 'closed@example.com', 'contact_phone': '555-010-0199', 'best_time': 'evenings',
        'consent_text': 'My Information', 'status': 'claimed', 'claimed_by': pro, 'claimed_at': ago(5)})
    case = r[0]['id']
    mine = lambda: next(c for c in call('GET', f'{API}/leads', tok)[1]['mine'] if c['id'] == case)
    m = mine()
    check('active case: contact details and checklist shown', m['contact_phone'] == '555-010-0199' and m['checked_items'] == [[0, 0]] and m['homeowner'] is not None, m)
    check('pro closes the case', call('POST', f'{API}/leads/{case}/close', tok)[0] == 200)
    m = mine()
    check('closed: no contact details', m['contact_email'] is None and m['contact_phone'] is None and m['best_time'] is None and m['homeowner'] is None, m)
    check('closed: no checklist, documents, notes or timeline', not (m['checked_items'] or m['documents'] or m['notes'] or m['events']), m)
    check('closed: name still listed under past clients', m['contact_name'] == 'Closed Case' and m['status'] == 'closed')

try:
    if call('GET', STUB)[0] != 200: raise OSError
except OSError:
    sys.exit('Stripe stub not running: start the backend with `npm run dev:test`')
try:
    for group in (checkout_tests, recovery_tests, closed_case_tests):
        try: group()
        except Exception as e: check(f'{group.__name__} ran to the end', False, repr(e))
finally:
    for i in made: call('DELETE', f'{SB}/auth/v1/admin/users/{i}', SVC, apikey=SVC)

print(f'\n{ok} passed, {fail} failed')
sys.exit(1 if fail else 0)
