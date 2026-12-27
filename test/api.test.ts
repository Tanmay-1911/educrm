/** Attacks the running app the way a curious or careless counsellor would. Start it first with `npm run dev`. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { b64, hmacSign, sha256, signingText } from '../worker/crypto.ts'

const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
const vars = Object.fromEntries(readFileSync('.dev.vars', 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/"/g, '')]))

class Client {
  cookie = ''
  id = ''
  pair!: CryptoKeyPair
  async raw(path: string, method = 'GET', data?: unknown, extra: Record<string, string> = {}, change: (h: Record<string, string>) => void = () => {}) {
    const url = '/api' + path
    const body = data === undefined ? '' : JSON.stringify(data)
    const h: Record<string, string> = { cookie: this.cookie, ...extra }
    if (this.id) {
      const ts = String(Date.now()), nonce = crypto.randomUUID()
      const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.pair.privateKey, new TextEncoder().encode(signingText(method, url, ts, nonce, await sha256(body))))
      Object.assign(h, { 'x-device-id': this.id, 'x-device-ts': ts, 'x-device-nonce': nonce, 'x-device-sig': b64(sig) })
    }
    change(h)
    const r = await fetch(BASE + url, { method, headers: h, body: body || undefined })
    const c = r.headers.get('set-cookie')
    if (c) this.cookie = c.split(';')[0]
    const text = await r.text()
    return { status: r.status, text, json: JSON.parse(text), headers: h }
  }
  async login(name: string) {
    const r = await this.raw('/login', 'POST', { email: `${name}@educrm.example`, password: vars.DEMO_PASSWORD })
    assert.equal(r.status, 200, r.text)
    return this
  }
  async enrol(code = vars.REVIEWER_CODE) {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const r = await this.raw('/device/enrol', 'POST', { label: 'Test laptop', code, publicKey: await crypto.subtle.exportKey('jwk', pair.publicKey) })
    if (r.status === 200) { this.pair = pair; this.id = r.json.id }
    return r
  }
}
const staff = async (name: string) => { const c = await new Client().login(name); await c.enrol(); return c }
const phone = () => '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0')
const FULL = /\+?91\d{10}|\b[6-9]\d{9}\b|@example\.com"?.*[a-z]{3,}@example/

test('a right password on an unregistered device opens nothing', async () => {
  const c = await new Client().login('kabir')
  const r = await c.raw('/crm/today')
  assert.equal(r.status, 403)
  assert.equal(r.json.gate, 'unregistered')
  assert.equal((await c.enrol('WRONG-CODE')).status, 403)
})
test('a new device without the reviewer code waits for a manager, who can allow and block it', async () => {
  const c = await new Client().login('kabir')
  await c.enrol('')
  assert.equal((await c.raw('/crm/today')).json.gate, 'pending')
  const m = await staff('meera')
  assert.equal((await m.raw('/crm/admin/devices/' + c.id, 'POST', { status: 'approved' })).status, 200)
  assert.equal((await c.raw('/crm/today')).json.gate, 'network', 'an approved device is still blocked outside the office network')
  assert.equal((await m.raw('/crm/admin/devices/' + c.id, 'POST', { status: 'revoked' })).status, 200)
  assert.equal((await c.raw('/crm/today')).json.gate, 'revoked')
})
test('leaving the office blocks an approved device', async () => {
  const c = await staff('kabir')
  assert.equal((await c.raw('/crm/today')).status, 200)
  assert.equal((await c.raw('/crm/today', 'GET', undefined, { 'x-demo-outside': '1' })).json.gate, 'network')
})
test('stolen cookies, replays and edited requests fail', async () => {
  const c = await staff('kabir')
  const thief = new Client()
  thief.cookie = c.cookie
  assert.equal((await thief.raw('/crm/today')).status, 403)
  await thief.enrol()
  const ok = await c.raw('/crm/today')
  assert.equal(ok.status, 403, 'enrolling again moves the session to the new device only')
  const d = await staff('kabir')
  const first = await d.raw('/crm/today')
  const replay = await d.raw('/crm/today', 'GET', undefined, {}, (h) => Object.assign(h, first.headers))
  assert.equal(replay.status, 403)
  const moved = await d.raw('/crm/leads', 'GET', undefined, {}, (h) => { h['x-device-nonce'] = crypto.randomUUID() })
  assert.equal(moved.status, 403)
})
test('no response contains a full phone number or email, and there is no export', async () => {
  const c = await staff('meera')
  const list = await c.raw('/crm/leads?page=0')
  assert.equal(list.json.leads.length, 20)
  const page = await c.raw('/crm/leads/' + list.json.leads[0].id)
  for (const r of [list, page, await c.raw('/crm/board'), await c.raw('/crm/today'), await c.raw('/crm/report')]) {
    assert.equal(r.status, 200)
    assert.doesNotMatch(r.text, FULL)
    assert.doesNotMatch(r.text, /_enc|_hash/)
  }
  for (const p of ['/crm/export', '/crm/leads.csv', '/crm/leads/export']) assert.equal((await c.raw(p)).status, 404)
})
test('each role sees only its own students and pages', async () => {
  const [k, a, m] = await Promise.all([staff('kabir'), staff('arjun'), staff('meera')])
  const [nk, na, nm] = (await Promise.all([k, a, m].map((c) => c.raw('/crm/leads')))).map((r) => r.json.total)
  assert.ok(nk < na && na < nm, `${nk} ${na} ${nm}`)
  const today = (await m.raw('/crm/today')).json
  assert.ok(today.leads.length <= 20, 'never more than twenty at a time')
  for (const why of ['reply', 'follow', 'new']) assert.ok(today.leads.filter((l: any) => l.why === why).length >= Math.min(5, today.found[why]), `${why} is never crowded out`)
  const every = (await k.raw('/crm/leads')).json, few = (await k.raw('/crm/leads?stage=contacted')).json
  assert.equal(Object.values(every.counts as Record<string, number>).reduce((x, y) => x + y, 0), nk, 'the stage counts cover only this person\u2019s students')
  assert.equal(few.total, every.counts.contacted ?? 0); assert.equal(few.all, nk)
  const all = (await m.raw('/crm/leads?page=1')).json.leads
  const other = all.find((l: any) => l.owner !== 'Kabir Sethi')
  assert.equal((await k.raw('/crm/leads/' + other.id)).status, 404)
  assert.equal((await k.raw('/crm/leads/' + other.id, 'PATCH', { stage: 'lost' })).status, 404)
  assert.equal((await k.raw('/crm/admin/log')).status, 403)
  assert.equal((await a.raw('/crm/admin/security')).status, 403)
  assert.equal((await k.raw('/crm/report')).status, 403)
})
test('one phone number on seven channels gives one timeline', async () => {
  const p = phone()
  const pub = new Client()
  assert.equal((await pub.raw('/public/enquiry', 'POST', { name: 'Test Student', phone: p, course: 'BBA', consent: true, adult: true, message: `my number is ${p}` })).status, 200)
  const chat = await pub.raw('/public/chat/start', 'POST', { name: 'Test Student', phone: '+91 ' + p, course: 'BBA', consent: true, adult: true, message: 'Asked on the form' })
  const token = { 'x-chat-token': chat.json.token }
  assert.equal((await pub.raw('/public/chat/messages', 'GET', undefined, token)).json.messages[0]?.body, 'Asked on the form', 'the first question is not lost')
  await pub.raw('/public/chat/send', 'POST', { body: 'Hello from chat' }, token)
  for (const ch of ['whatsapp', 'sms', 'call', 'email', 'video']) {
    const body = JSON.stringify({ id: `t-${p}-${ch}`, phone: '0' + p, body: `Hello from ${ch}` })
    const ts = String(Date.now())
    const h = { 'x-gateway-ts': ts, 'x-gateway-signature': await hmacSign(vars.GATEWAY_SECRET, `${ch}\n${ts}\n${body}`) }
    const hit = () => fetch(`${BASE}/api/gateway/${ch}`, { method: 'POST', headers: h, body }).then((r) => r.json() as any)
    assert.deepEqual(await hit(), { ok: true, duplicate: false })
    assert.deepEqual(await hit(), { ok: true, duplicate: true })
  }
  const bad = await fetch(`${BASE}/api/gateway/sms`, { method: 'POST', headers: { 'x-gateway-ts': String(Date.now()), 'x-gateway-signature': 'AAAA' }, body: '{}' })
  assert.equal(bad.status, 401)

  const m = await staff('meera')
  assert.equal((await m.raw('/crm/leads', 'POST', { name: 'Test Student', phone: p, course: 'BBA', consent: true })).json.isNew, false)
  const found = (await m.raw('/crm/leads?q=' + p)).json
  assert.equal(found.total, 1)
  const s = await m.raw('/crm/leads/' + found.leads[0].id)
  const seen = new Set(s.json.events.map((e: any) => e.channel))
  for (const ch of ['call', 'whatsapp', 'sms', 'email', 'webchat', 'video', 'walkin']) assert.ok(seen.has(ch), ch)
  assert.doesNotMatch(s.text, new RegExp(p))
  assert.equal(s.json.lead.owner === 'Kabir Sethi' || s.json.lead.owner === 'Rohan Das', true, 'BBA goes to a BBA counsellor')

  const id = found.leads[0].id
  assert.equal((await m.raw(`/crm/leads/${id}/send`, 'POST', { channel: 'whatsapp', body: 'Text me on 98765 43210' })).status, 400)
  assert.equal((await m.raw(`/crm/leads/${id}/send`, 'POST', { channel: 'webchat', body: 'Hi from the counsellor' })).json.status, 'delivered')
  const mine = (await pub.raw('/public/chat/messages', 'GET', undefined, token)).json.messages
  assert.deepEqual(mine.map((x: any) => x.body), ['Asked on the form', 'Hello from chat', 'Hi from the counsellor'], 'a visitor sees only this chat')
})
test('blocked attempts are in the log, and opening too many students is stopped', async () => {
  const m = await staff('meera')
  const log = await m.raw('/crm/admin/log?blocked=1')
  assert.ok(log.json.rows.some((r: any) => r.action === 'open_crm') && log.json.rows.some((r: any) => r.action === 'share_contact'))
  // The manager sees every student, so is the one who can reach the limit. Wait ten minutes before running this file again.
  let opened = 0, last = 200
  for (let page = 0; page < 3 && last === 200; page++) for (const l of (await m.raw('/crm/leads?page=' + page)).json.leads) {
    last = (await m.raw('/crm/leads/' + l.id)).status
    if (last !== 200) break
    opened++
  }
  assert.equal(last, 429)
  assert.ok(opened <= 40, `opened ${opened}`)
})
