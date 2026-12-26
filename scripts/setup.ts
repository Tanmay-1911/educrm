/**
 * Makes local secrets (.dev.vars) and synthetic data (seed.sql). Every student here is invented.
 * Usage: node scripts/setup.ts
 * Existing .dev.vars values are reused, so running it again keeps the same keys.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { b64, hashPassword, randomId, vault } from '../worker/crypto.ts'
import { maskEmail, maskPhone } from '../worker/privacy.ts'

const vars: Record<string, string> = {}
if (existsSync('.dev.vars')) for (const l of readFileSync('.dev.vars', 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) vars[l.slice(0, i)] = l.slice(i + 1).replace(/^"|"$/g, '') }
for (const k of ['DEMO_PASSWORD', 'REVIEWER_CODE']) if (process.env[k]) vars[k] = process.env[k]!
vars.DATA_KEY ||= b64(crypto.getRandomValues(new Uint8Array(32)))
vars.GATEWAY_SECRET ||= randomId(32)
vars.REVIEWER_CODE ||= 'REVIEW-' + randomId(6)
vars.DEMO_PASSWORD ||= 'Demo-' + randomId(9)
writeFileSync('.dev.vars', Object.entries(vars).map(([k, v]) => `${k}="${v}"`).join('\n') + '\n', { mode: 0o600 })

const v = await vault(vars.DATA_KEY)
const q = (x: string | number | null) => (x === null ? 'NULL' : typeof x === 'number' ? String(x) : `'${x.replaceAll("'", "''")}'`)
const out: string[] = []
const insert = (table: string, row: Record<string, string | number | null>) =>
  out.push(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.values(row).map(q).join(',')});`)

// Repeatable random numbers, so every run gives the same students.
let s = 20261226
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]

const COURSES = ['BBA', 'MBA', 'B.Tech CSE', 'BCA', 'B.Com', 'BA Design']
insert('teams', { id: 't-north', name: 'North team' })
insert('teams', { id: 't-south', name: 'South team' })
const people = [
  ['u-meera', 'Meera Nair', 'manager', null, ''],
  ['u-arjun', 'Arjun Rao', 'lead', 't-north', ''],
  ['u-farah', 'Farah Khan', 'lead', 't-south', ''],
  ['u-kabir', 'Kabir Sethi', 'counsellor', 't-north', 'BBA,MBA'],
  ['u-divya', 'Divya Pillai', 'counsellor', 't-north', 'B.Tech CSE,BCA'],
  ['u-rohan', 'Rohan Das', 'counsellor', 't-south', 'B.Com,BBA'],
  ['u-sneha', 'Sneha Joshi', 'counsellor', 't-south', 'BA Design,MBA'],
] as const
for (const [id, name, role, team_id, courses] of people) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)))
  insert('users', { id, name, email: `${name.split(' ')[0].toLowerCase()}@educrm.example`, role, team_id, courses, pw_salt: salt, pw_hash: await hashPassword(vars.DEMO_PASSWORD, salt) })
}
insert('networks', { id: 'n-example', label: 'Example office (replace me)', cidr: '203.0.113.0/28' })

const first = ['Aarav', 'Riya', 'Ishaan', 'Ananya', 'Vivaan', 'Diya', 'Kunal', 'Pooja', 'Nikhil', 'Tara', 'Yash', 'Isha', 'Dev', 'Neha', 'Aditi', 'Sahil', 'Zoya', 'Manav', 'Kavya', 'Harsh']
const last = ['Sharma', 'Verma', 'Iyer', 'Reddy', 'Gupta', 'Bose', 'Menon', 'Patil', 'Singh', 'Mishra']
const cities = ['Bengaluru', 'Pune', 'Lucknow', 'Jaipur', 'Kochi', 'Indore', 'Patna', 'Nagpur']
const sources = ['website', 'whatsapp', 'call', 'walkin', 'webchat', 'email', 'sms']
const stages = ['new', 'new', 'contacted', 'contacted', 'contacted', 'counselled', 'counselled', 'applied', 'applied', 'admitted', 'lost']
const asks = ['What are the fees for {c}?', 'Is hostel available for {c} students?', 'What is the last date to apply for {c}?', 'Do you offer a scholarship for {c}?']
const replies = ['Thanks for asking about {c}. I have shared the fee details. Can we talk tomorrow?', 'Yes, hostel is available. Would you like to visit the campus this week?', 'Applications for {c} are open. I can help you fill in the form.']
const HOUR = 3_600_000
const now = Date.now()
const cons = people.filter((p) => p[2] === 'counsellor')

for (let i = 0; i < 64; i++) {
  const id = `s-${String(i + 1).padStart(3, '0')}`
  const name = `${first[i % 20]} ${last[(i * 3 + Math.floor(i / 20)) % 10]}`
  // Made-up numbers and example.com addresses. The seeded channels are simulated, so none of them is ever contacted.
  const phone = '+9190000' + String(55000 + i).padStart(5, '0')
  const email = `${name.toLowerCase().replace(' ', '.')}${i}@example.com`
  const course = pick(COURSES)
  const fits = cons.filter((c) => c[4].split(',').includes(course))
  const owner = fits[i % fits.length]
  const stage = pick(stages)
  const source = pick(sources)
  const created = now - Math.floor((stage === 'new' ? 0.2 + rnd() * 1.5 : 3 + rnd() * 20) * 24 * HOUR)
  const waiting = !['admitted', 'lost', 'new'].includes(stage) && rnd() < 0.3
  const lastIn = now - Math.floor((0.2 + rnd() * 6) * HOUR)
  const follow = ['contacted', 'counselled', 'applied'].includes(stage) && !waiting
  insert('leads', {
    id, name, phone_enc: await v.seal(phone), phone_hash: await v.lookup(phone), phone_mask: maskPhone(phone),
    email_enc: await v.seal(email), email_hash: await v.lookup(email), email_mask: maskEmail(email),
    course, city: pick(cities), source, stage, owner_id: owner[0], team_id: owner[3],
    next_action: follow ? pick(['Call about fees', 'Send the application form', 'Confirm campus visit', 'Check documents']) : null,
    next_action_at: follow ? now + Math.floor((rnd() * 5 - 1) * 24 * HOUR) : null,
    waiting_since: waiting ? lastIn : null, consent_at: created, consent_by: 'Student, synthetic data', synthetic: 1, created_at: created,
  })
  let n = 0
  const ev = async (channel: string, direction: string, body: string, at: number, user: string | null = null, meta = {}) =>
    insert('events', { id: `${id}-${++n}`, lead_id: id, channel, direction, body_enc: await v.seal(body.replaceAll('{c}', course)), meta: JSON.stringify(meta), user_id: user, simulated: ['webchat', 'walkin', 'system', 'note'].includes(channel) ? 0 : 1, created_at: at })
  await ev(source === 'website' ? 'webchat' : source, 'in', pick(asks), created, null, source === 'website' ? { form: true } : {})
  await ev('system', 'internal', `Given to ${owner[1]}: handles {c}, lightest load.`, created + 1000)
  if (stage !== 'new') {
    await ev('call', 'out', 'Explained the course and fees. Parents will join the next call.', created + 3 * HOUR, owner[0], { minutes: 4 + Math.floor(rnd() * 9), status: 'connected' })
    await ev('whatsapp', 'out', pick(replies), created + 5 * HOUR, owner[0], { status: 'delivered' })
    if (rnd() < 0.5) await ev('email', 'out', 'Sent the {c} brochure and the fee sheet.', created + 26 * HOUR, owner[0], { status: 'sent' })
    if (['counselled', 'applied', 'admitted'].includes(stage)) await ev('video', 'out', 'Counselling session with the student and a parent.', created + 40 * HOUR, owner[0], { status: 'invite sent' })
    if (['applied', 'admitted'].includes(stage)) await ev('walkin', 'in', 'Visited the office with documents.', created + 60 * HOUR, owner[0])
  }
  if (waiting) await ev(pick(['whatsapp', 'sms', 'email', 'whatsapp']), 'in', pick(['Can you please share the hostel fees?', 'My father wants to talk to you. When are you free?', 'I have filled the form. What is next?', 'Is there an instalment option?']), lastIn)
}
writeFileSync('seed.sql', out.join('\n') + '\n')
console.log(`Made seed.sql: ${people.length} staff and 64 invented students.\nYour demo password and reviewer code are in .dev.vars (never commit this file).`)
