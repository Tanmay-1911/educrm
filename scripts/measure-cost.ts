/**
 * Measures what a working day costs on Cloudflare's free plan, using the real code and a real local D1 database.
 * It fills a college with 20 counsellors and 300 students each, runs every screen and action, and counts database rows.
 * Run: node scripts/measure-cost.ts
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import { b64, sha256, signingText } from '../worker/crypto.ts'
import app from '../worker/index.ts'

const SEATS = 20, EACH = 300
const dir = mkdtempSync(join(tmpdir(), 'educrm-cost-'))
const wr = (...a: string[]) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', dir], { stdio: 'ignore', env: { ...process.env, CI: '1' } })
execFileSync('node', ['scripts/setup.ts'], { stdio: 'ignore' })
wr('migrations', 'apply', 'educrm')
wr('execute', 'educrm', '--file', 'seed.sql', '--yes')
const { env, dispose } = await getPlatformProxy<any>({ persist: { path: join(dir, 'v3') } })
const raw = env.DB as D1Database

for (let i = 0; i < SEATS - 4; i++) await raw.prepare("INSERT INTO users SELECT ?,?,?,role,team_id,courses,pw_salt,pw_hash,1 FROM users WHERE email='kabir@educrm.example'").bind(`x${i}`, `Test ${i}`, `x${i}@educrm.example`).run()
const owners = (await raw.prepare("SELECT id,team_id FROM users WHERE role='counsellor'").all<{ id: string; team_id: string }>()).results
const stages = ['new', 'contacted', 'counselled', 'applied', 'admitted', 'lost']
const now = Date.now()
for (const o of owners) {
  await raw.batch(Array.from({ length: EACH }, (_, i) => raw.prepare('INSERT INTO leads (id,name,course,source,stage,owner_id,team_id,waiting_since,created_at,synthetic) VALUES (?,?,?,?,?,?,?,?,?,1)')
    .bind(`${o.id}-${i}`, `Student ${i}`, 'BBA', 'website', stages[i % 6], o.id, o.team_id, i % 5 ? null : now - i * 5000, now - i * 1000)))
  await raw.batch(Array.from({ length: 30 }, (_, i) => raw.prepare("INSERT INTO events (id,lead_id,channel,direction,body_enc,created_at) SELECT ?,?,'note','internal',body_enc,? FROM events LIMIT 1").bind(`${o.id}-e${i}`, `${o.id}-1`, now - i)))
}

// Counts rows on every query the app makes.
let reads = 0, writes = 0
const count = (r: any) => { reads += r.meta.rows_read ?? 0; writes += r.meta.rows_written ?? 0; return r }
const wrap = (s: D1PreparedStatement): any => ({
  inner: s, bind: (...a: unknown[]) => wrap(s.bind(...a)), all: async () => count(await s.all()), run: async () => count(await s.run()),
  first: async () => count(await s.all()).results[0] ?? null,
})
const vars = Object.fromEntries(readFileSync('.dev.vars', 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/"/g, '')]))
const E = { DEMO_MODE: 'true', ...vars, DB: { prepare: (q: string) => wrap(raw.prepare(q)), batch: async (l: any[]) => (await raw.batch(l.map((x) => x.inner))).map(count) } }

const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
class User {
  cookie = ''; device = ''
  async go(path: string, method = 'GET', data?: unknown, extra: Record<string, string> = {}) {
    const url = '/api' + path, body = data === undefined ? '' : JSON.stringify(data), ts = String(Date.now()), nonce = crypto.randomUUID()
    const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(signingText(method, url, ts, nonce, await sha256(body)))))
    reads = writes = 0
    const r = await app.request(url, { method, body: body || undefined, headers: { cookie: this.cookie, ...(this.device && { 'x-device-id': this.device, 'x-device-ts': ts, 'x-device-nonce': nonce, 'x-device-sig': sig }), ...extra } }, E)
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
    this.cookie = r.headers.get('set-cookie')?.split(';')[0] ?? this.cookie
    return { json: (await r.json()) as any, reads, writes }
  }
  async in(email: string) {
    await this.go('/login', 'POST', { email: email + '@educrm.example', password: vars.DEMO_PASSWORD })
    this.device = (await this.go('/device/enrol', 'POST', { label: 'M', code: vars.REVIEWER_CODE, publicKey: await crypto.subtle.exportKey('jwk', pair.publicKey) })).json.id
    return this
  }
}
const table: Record<string, { reads: number; writes: number }> = {}
const note = (name: string, r: { reads: number; writes: number }) => { table[name] = { reads: r.reads, writes: r.writes } }

const c = await new User().in('divya'), m = await new User().in('meera'), s = new User()
const lead = `${(await raw.prepare("SELECT id FROM users WHERE email='divya@educrm.example'").first<{ id: string }>())!.id}-1`
note('Change check, list', await c.go('/crm/pulse'))
note('Change check, one student', await c.go('/crm/pulse?lead=' + lead))
note('Change check, manager', await m.go('/crm/pulse'))
for (const [who, u] of [['counsellor', c], ['manager', m]] as const) for (const p of ['today', 'board', 'leads']) note(`Open ${p}, ${who}`, await u.go('/crm/' + p))
note('Open a student', await c.go('/crm/leads/' + lead))
note('Reload a student after a change', await c.go(`/crm/leads/${lead}?refresh=1`))
note('Reload today after a change', await c.go('/crm/today?refresh=1'))
note('Reload the waiting list beside a student', await c.go('/crm/today?preview=1&refresh=1'))
note('Change stage', await c.go('/crm/leads/' + lead, 'PATCH', { stage: 'applied' }))
note('Set a next step', await c.go('/crm/leads/' + lead, 'PATCH', { next_action: 'Call', next_action_at: now + 9e7 }))
note('Write a note', await c.go(`/crm/leads/${lead}/send`, 'POST', { channel: 'note', body: 'Hello' }))
const chat = await s.go('/public/chat/start', 'POST', { name: 'Chat', phone: '9812300009', course: 'BCA', consent: true, adult: true })
note('Student starts a chat', chat)
const t = { 'x-chat-token': chat.json.token }
note('Student sends a chat message', await s.go('/public/chat/send', 'POST', { body: 'Hello' }, t))
for (let i = 0; i < 9; i++) await s.go('/public/chat/send', 'POST', { body: 'Hello' }, t)
note('Student chat check, first', await s.go('/public/chat/messages', 'GET', undefined, t))
note('Student chat check, later', await s.go('/public/chat/messages', 'GET', undefined, t))
note('Sign in', await c.go('/login', 'POST', { email: 'divya@educrm.example', password: vars.DEMO_PASSWORD }))
console.table(table)
await dispose()
rmSync(dir, { recursive: true, force: true })
