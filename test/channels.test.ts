/** Checks the real email, WhatsApp and browser call code against stand-ins for Gmail and Meta. Starts its own server and database. */
import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { b64, hmacSign, sha256, signingText } from '../worker/crypto.ts'

const PORT = 8799, MOCK = 8798, BASE = `http://localhost:${PORT}`
const vars = Object.fromEntries(readFileSync('.dev.vars', 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/"/g, '')]))
const KEYS = { EMAIL_SCRIPT_URL: `http://localhost:${MOCK}/exec`, EMAIL_SCRIPT_SECRET: 'test-email', WHATSAPP_API: `http://localhost:${MOCK}`, WHATSAPP_TOKEN: 'test-token', WHATSAPP_PHONE_ID: '111', WHATSAPP_APP_SECRET: 'test-app', WHATSAPP_VERIFY_TOKEN: 'test-verify', SMS_API: `http://localhost:${MOCK}`, SMS_USER: 'u', SMS_PASSWORD: 'p', SMS_SIGNING_KEY: 'test-sms', SMS_NUMBERS: '+919812300011', SMS_SIM: '1', EXOTEL_API: `http://localhost:${MOCK}`, EXOTEL_SID: 'acc', EXOTEL_KEY: 'k', EXOTEL_TOKEN: 't', EXOTEL_NUMBER: '08000000000', COUNSELLOR_PHONE: '+919812300099', APP_URL: BASE }
const dir = mkdtempSync(join(tmpdir(), 'educrm-'))
const got: { url: string; auth?: string; body: any }[] = []
let refuse = false
let mock: Server, app: ChildProcess

before(async () => {
  mock = createServer((q, r) => {
    if (q.url === '/echo') return void r.end('{"ok":true}')
    let raw = ''
    q.on('data', (d) => (raw += d)).on('end', () => {
      got.push({ url: q.url!, auth: q.headers.authorization, body: q.url!.startsWith('/v1/') ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw) })
      if (refuse) { r.statusCode = 400; return void r.end('{"error":{"code":131047}}') }
      // Apps Script answers with a redirect to the real reply.
      if (q.url === '/exec') { r.writeHead(302, { location: `http://localhost:${MOCK}/echo` }); return void r.end() }
      if (q.url === '/3rdparty/v1/messages') { r.statusCode = 202; return void r.end('{"id":"sms1","state":"Pending"}') }
      if (q.url!.startsWith('/v1/')) return void r.end('{"Call":{"Sid":"c1","Status":"in-progress"}}')
      r.end('{"messages":[{"id":"wamid.1"}]}')
    })
  }).listen(MOCK)
  const wr = (...a: string[]) => execFileSync('npx', ['wrangler', ...a, '--local', '--persist-to', dir], { stdio: 'ignore', env: { ...process.env, CI: '1' } })
  execFileSync('node', ['scripts/setup.ts'], { stdio: 'ignore' })
  wr('d1', 'migrations', 'apply', 'educrm')
  wr('d1', 'execute', 'educrm', '--file', 'seed.sql', '--yes')
  app = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--persist-to', dir, ...Object.entries(KEYS).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio: 'ignore', detached: true })
  for (let i = 0; ; i++) {
    if (await fetch(BASE + '/api/me').then(() => true, () => false)) break
    if (i > 80) throw new Error('The server did not start')
    await new Promise((r) => setTimeout(r, 500))
  }
}, { timeout: 90_000 })
after(() => { process.kill(-app.pid!); mock.close(); mock.closeAllConnections(); rmSync(dir, { recursive: true, force: true }) })

async function meera() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  let cookie = '', id = ''
  const go = async (path: string, method = 'GET', data?: unknown) => {
    const url = '/api' + path, body = data === undefined ? '' : JSON.stringify(data), ts = String(Date.now()), nonce = crypto.randomUUID()
    const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(signingText(method, url, ts, nonce, await sha256(body)))))
    const r = await fetch(BASE + url, { method, body: body || undefined, headers: { cookie, ...(id && { 'x-device-id': id, 'x-device-ts': ts, 'x-device-nonce': nonce, 'x-device-sig': sig }) } })
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
    return { status: r.status, json: (await r.json()) as any }
  }
  await go('/login', 'POST', { email: 'meera@educrm.example', password: vars.DEMO_PASSWORD })
  id = (await go('/device/enrol', 'POST', { label: 'Test', code: vars.REVIEWER_CODE, publicKey: await crypto.subtle.exportKey('jwk', pair.publicKey) })).json.id
  return go
}
const pub = async (path: string, data?: unknown, token = '') => {
  const r = await fetch(`${BASE}/api/public${path}`, { method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined, headers: { 'x-chat-token': token } })
  return { status: r.status, json: (await r.json()) as any }
}
const find = async (m: Awaited<ReturnType<typeof meera>>, q: string) => (await m('/crm/leads?q=' + encodeURIComponent(q))).json.leads[0].id as string
const metaPost = (raw: string, secret = KEYS.WHATSAPP_APP_SECRET) =>
  fetch(BASE + '/api/hooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') } })

test('WhatsApp: Meta can verify the address, a signed message arrives once, and the reply goes out', async () => {
  const check = (t: string) => fetch(`${BASE}/api/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`)
  assert.equal(await (await check('test-verify')).text(), '42')
  assert.equal((await check('wrong')).status, 403)
  const raw = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '919812300001', profile: { name: 'Wa Test' } }], messages: [{ id: 'wamid.in', from: '919812300001', type: 'text', text: { body: 'Hello from WhatsApp' } }] } }] }] })
  assert.equal((await metaPost(raw, 'wrong')).status, 401)
  assert.equal((await metaPost(raw)).status, 200)
  assert.equal((await metaPost(raw)).status, 200)
  const m = await meera(), id = await find(m, '9812300001')
  const s = (await m('/crm/leads/' + id)).json
  assert.equal(s.events.filter((e: any) => e.channel === 'whatsapp').length, 1)
  assert.deepEqual((await m(`/crm/leads/${id}/send`, 'POST', { channel: 'whatsapp', body: 'Hi' })).json, { status: 'sent', simulated: false })
  const sent = got.at(-1)!
  assert.equal(sent.url, '/111/messages'); assert.equal(sent.auth, 'Bearer test-token'); assert.equal(sent.body.to, '919812300001'); assert.equal(sent.body.text.body, 'Hi')
  const wa = async () => (await m('/crm/leads/' + id)).json.events.find((e: any) => e.channel === 'whatsapp' && e.direction === 'out').meta
  const status = (status: string, errors?: unknown) => metaPost(JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status, errors }] } }] }] }))
  await status('read'); await status('delivered')
  assert.equal((await wa()).status, 'read', 'a late report does not undo a newer one')
  await status('failed', [{ code: 131026 }])
  assert.deepEqual([(await wa()).status, (await wa()).code], ['failed', 131026])
  assert.ok((await m('/crm/leads/' + id)).json.lead.waiting_since, 'the student is waiting again')
  refuse = true
  const failed = await m(`/crm/leads/${id}/send`, 'POST', { channel: 'whatsapp', body: 'Not delivered' })
  refuse = false
  assert.equal(failed.status, 400)
  assert.ok(!(await m('/crm/leads/' + id)).json.events.some((e: any) => e.body === 'Not delivered'), 'a failed message is not shown as sent')
})

test('SMS: only messages meant for us are kept, and real SMS never goes to a stranger', async () => {
  let n = 0
  const hook = (event: string, payload: object, key = 'test-sms', age = 0) => {
    const raw = JSON.stringify({ id: 'evt' + ++n, event, payload }), ts = String(Math.floor(Date.now() / 1000) - age)
    return fetch(BASE + '/api/hooks/sms', { method: 'POST', body: raw, headers: { 'x-timestamp': ts, 'x-signature': createHmac('sha256', key).update(raw + ts).digest('hex') } }).then((r) => r.status)
  }
  const text = (sender: string, message: string) => ({ messageId: 'm', sender, message })
  assert.equal(await hook('sms:received', text('9812300012', 'EDUCRM hi'), 'wrong'), 401)
  assert.equal(await hook('sms:received', text('9812300012', 'EDUCRM hi'), 'test-sms', 900), 401)
  assert.equal(await hook('sms:received', text('VM-MYBANK', 'EDUCRM Your code is 123456')), 200)
  assert.equal(await hook('sms:received', text('+919812300013', 'Dinner at 8?')), 200)
  const m = await meera(), total = async (q: string) => (await m('/crm/leads?q=' + q)).json.total
  assert.equal(await total('9812300013'), 0, 'a private message is not kept')
  assert.equal(await hook('sms:received', text('+919812300012', 'EDUCRM Is BCA open?')), 200)
  assert.equal(await hook('sms:received', text('9812300012', 'Second message')), 200)
  const id = await find(m, '9812300012')
  const events = async () => (await m('/crm/leads/' + id)).json.events.filter((e: any) => e.channel === 'sms')
  assert.equal((await events()).length, 2)
  assert.deepEqual((await m(`/crm/leads/${id}/send`, 'POST', { channel: 'sms', body: 'Yes it is' })).json, { status: 'sent', simulated: false })
  assert.equal(got.at(-1)!.url, '/3rdparty/v1/messages'); assert.deepEqual(got.at(-1)!.body.phoneNumbers, ['+919812300012']); assert.equal(got.at(-1)!.body.simNumber, 1); assert.equal(got.at(-1)!.auth, 'Basic ' + btoa('u:p'))
  await hook('sms:delivered', { messageId: 'sms1' })
  const out = async () => (await events()).find((e: any) => e.direction === 'out').meta
  assert.equal((await out()).status, 'delivered')
  await hook('sms:failed', { messageId: 'sms1', reason: 'No service' })
  assert.equal((await out()).reason, 'No service')

  for (const phone of ['9812300011', '9812300014']) await pub('/enquiry', { name: 'Sms Test', phone, course: 'BCA', consent: true, adult: true })
  const send = async (phone: string) => (await m(`/crm/leads/${await find(m, phone)}/send`, 'POST', { channel: 'sms', body: 'Hello' })).status
  assert.equal(await send('9812300011'), 200, 'the listed number may be texted first')
  const sent = got.length
  assert.equal(await send('9812300014'), 400)
  assert.equal(got.length, sent, 'a stranger is never texted')
})

test('phone: both people are rung by the college number, and only the phone company can report the result', async () => {
  const m = await meera()
  for (const phone of ['9812300011', '9812300015']) await pub('/enquiry', { name: 'Call Test', phone, course: 'BCA', consent: true, adult: true })
  const id = await find(m, '9812300011'), stranger = await find(m, '9812300015')
  const call = (who: string) => m(`/crm/leads/${who}/send`, 'POST', { channel: 'call', body: 'Phone call.' })
  const last = async () => (await m('/crm/leads/' + id)).json.events.filter((e: any) => e.channel === 'call' && e.direction === 'out').at(-1).meta
  const report = async (body: object, url = got.at(-1)!.body.StatusCallback) => (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status

  const sent = got.length
  assert.equal((await call(stranger)).json.simulated, true)
  assert.equal(got.length, sent, 'a stranger is never rung')
  assert.deepEqual((await call(id)).json, { status: 'ringing', simulated: false })
  const asked = got.at(-1)!
  assert.equal(asked.url, '/v1/Accounts/acc/Calls/connect.json'); assert.equal(asked.auth, 'Basic ' + btoa('k:t'))
  assert.equal(asked.body.From, '+919812300099'); assert.equal(asked.body.To, '+919812300011'); assert.equal(asked.body.CallerId, '08000000000')

  assert.equal(await report({ Status: 'completed', ConversationDuration: 60 }, asked.body.StatusCallback.replace(/sig=.*/, 'sig=AAAA')), 401)
  assert.equal((await last()).status, 'ringing')
  assert.equal(await report({ Status: 'completed', ConversationDuration: 130 }), 200)
  assert.equal((await last()).status, 'connected'); assert.equal((await last()).minutes, 2)

  await call(id)
  await report({ Status: 'completed', Duration: 25, ConversationDuration: 0 })
  assert.equal((await last()).status, 'failed'); assert.equal((await last()).reason, 'no-answer')
  assert.ok((await m('/crm/leads/' + id)).json.lead.waiting_since, 'a call nobody answered is not a reply')
})

test('email: a signed email arrives once and the reply is signed for the Gmail script', async () => {
  const raw = JSON.stringify({ id: 'g1', email: 'mailtest@example.com', name: 'Mail Test', body: 'Hello from email' })
  const post = async (secret: string) => { const ts = String(Date.now()); return fetch(BASE + '/api/hooks/email', { method: 'POST', body: raw, headers: { 'x-gateway-ts': ts, 'x-gateway-signature': await hmacSign(secret, `email\n${ts}\n${raw}`) } }) }
  assert.equal((await post('wrong')).status, 401)
  assert.deepEqual(await (await post('test-email')).json(), { ok: true, duplicate: false })
  assert.deepEqual(await (await post('test-email')).json(), { ok: true, duplicate: true })
  const m = await meera(), id = await find(m, 'Mail Test')
  assert.equal((await m(`/crm/leads/${id}/send`, 'POST', { channel: 'email', body: 'Fees attached' })).json.simulated, false)
  const { ts, to, body, sig } = got.at(-1)!.body
  assert.equal(to, 'mailtest@example.com')
  // The same sum Apps Script does.
  assert.equal(sig, createHmac('sha256', 'test-email').update(`${ts}\n${to}\n${body}`).digest('base64'))
})

test('an email can be added once, and never one that belongs to another student', async () => {
  for (const phone of ['9812300004', '9812300005']) await pub('/enquiry', { name: 'Add Email', phone, course: 'BCA', consent: true, adult: true })
  const m = await meera(), [a, b] = [await find(m, '9812300004'), await find(m, '9812300005')]
  const add = (id: string, email: string) => m('/crm/leads/' + id, 'PATCH', { email }).then((r) => r.status)
  assert.equal(await add(a, 'not an email'), 400)
  assert.equal(await add(a, 'new.student@example.com'), 200)
  assert.equal(await add(a, 'other@example.com'), 409)
  assert.equal(await add(b, 'NEW.student@example.com'), 409)
  assert.equal((await m('/crm/leads/' + a)).json.lead.email, 'n•••••@example.com')
  assert.equal((await m(`/crm/leads/${a}/send`, 'POST', { channel: 'email', body: 'Hello' })).json.simulated, false)
  assert.equal(got.at(-1)!.body.to, 'new.student@example.com')
})

test('nothing real is ever sent to an invented student', async () => {
  const m = await meera(), n = got.length
  const id = (await m('/crm/leads?page=2')).json.leads[0].id
  assert.equal((await m(`/crm/leads/${id}/send`, 'POST', { channel: 'whatsapp', body: 'Hi' })).json.simulated, true)
  assert.equal(got.length, n)
})

test('browser call: only the student being called can answer, and it lands on the timeline once', async () => {
  const start = (phone: string) => pub('/chat/start', { name: 'Call Test', phone, course: 'BBA', consent: true, adult: true }).then((r) => r.json.token as string)
  const [token, other] = await Promise.all([start('9812300002'), start('9812300003')])
  await Promise.all([pub('/chat/messages', undefined, token), pub('/chat/messages', undefined, other)])
  const m = await meera(), id = await find(m, '9812300002')
  const call = (await m(`/crm/leads/${id}/calls`, 'POST', { kind: 'video', offer: 'v=0 offer' })).json.id
  assert.equal((await pub('/chat/messages', undefined, token)).json.call.offer, 'v=0 offer')
  assert.equal((await pub('/chat/messages', undefined, other)).json.call, null)
  assert.equal((await pub('/chat/calls/' + call, { answer: 'v=0 answer' }, other)).status, 404)
  assert.equal((await pub('/chat/calls/' + call, { answer: 'v=0 answer' }, token)).status, 200)
  assert.deepEqual((await m('/crm/calls/' + call)).json, { status: 'active', answer: 'v=0 answer' })
  await Promise.all([m(`/crm/calls/${call}/end`, 'POST'), pub('/chat/calls/' + call, { end: true }, token)])
  const s = (await m('/crm/leads/' + id)).json
  assert.equal(s.events.filter((e: any) => e.channel === 'video').length, 1)
  assert.deepEqual((await m('/crm/calls/' + call)).json, { status: 'ended', answer: null })
})

test('right sign-ins never lock an account, eight wrong ones do', async () => {
  const login = (password: string) => fetch(BASE + '/api/login', { method: 'POST', body: JSON.stringify({ email: 'sneha@educrm.example', password }) }).then((r) => r.status)
  for (let i = 0; i < 10; i++) assert.equal(await login(vars.DEMO_PASSWORD), 200)
  for (let i = 0; i < 8; i++) assert.equal(await login('wrong'), 401)
  assert.equal(await login(vars.DEMO_PASSWORD), 429)
})
