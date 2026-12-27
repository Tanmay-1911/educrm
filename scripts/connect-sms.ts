/** Asks the SMS gateway to report to this app. Prints its answers, never a key or a number. */
const env = (k: string) => (process.env[k] ?? '').trim()
const headers = { authorization: 'Basic ' + btoa(`${env('SMS_USER')}:${env('SMS_PASSWORD')}`), 'content-type': 'application/json' }
const url = env('APP_URL') + '/api/hooks/sms'
const ask = async (path: string, body?: unknown) => {
  const r = await fetch('https://api.sms-gate.app/3rdparty/v1/' + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) console.log(`::warning::SMS ${path}: the gateway said ${r.status}`)
  return r.ok ? ((await r.json().catch(() => null)) as any) : null
}

for (const k of ['SMS_PASSWORD', 'SMS_SIGNING_KEY', 'SMS_NUMBERS']) if (!env(k)) console.log(`::warning::${k} is not saved`)
const devices = await ask('devices')
if (devices) console.log('SMS phone: ' + (devices.map((d: any) => 'last seen ' + d.lastSeen).join(', ') || 'none registered'))
// Passing on received SMS is off unless asked for, because a personal phone also gets bank codes.
const events = ['sms:delivered', 'sms:failed', ...(env('SMS_RECEIVE') === 'yes' ? ['sms:received'] : [])]
const hooks = await ask('webhooks')
if (hooks) {
  for (const event of events) {
    const there = hooks.some((h: any) => h.url === url && h.event === event)
    if (there || (await ask('webhooks', { url, event }))) console.log(`SMS ${event}: connected`)
  }
  for (const h of hooks.filter((h: any) => h.url === url && !events.includes(h.event))) {
    const r = await fetch('https://api.sms-gate.app/3rdparty/v1/webhooks/' + encodeURIComponent(h.id), { method: 'DELETE', headers })
    console.log(r.ok ? `SMS ${h.event}: disconnected` : `::warning::SMS ${h.event}: could not disconnect, ${r.status}`)
  }
}
// Why recent messages failed, without their text or numbers.
const recent = await ask('messages?limit=5')
if (Array.isArray(recent)) for (const m of recent) console.log(`SMS message ${m.state}: ${(m.recipients ?? []).map((r: any) => r.error ?? 'no error').join(', ').replace(/\d{6,}/g, '[number]')}`)
export {}
