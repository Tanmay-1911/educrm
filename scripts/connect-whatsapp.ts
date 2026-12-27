/** Checks the WhatsApp keys with Meta and points the number at this app. Prints Meta's answers, never a key. */
const env = (k: string) => (process.env[k] ?? '').trim()
const token = env('WHATSAPP_TOKEN'), secret = env('WHATSAPP_APP_SECRET'), appId = env('WHATSAPP_APP_ID'), account = env('WHATSAPP_ACCOUNT_ID')
const appKey = `${appId}|${secret}`

async function ask(what: string, path: string, key: string, form?: Record<string, string>) {
  const r = await fetch('https://graph.facebook.com/v25.0/' + path, { method: form ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key }, body: form && new URLSearchParams(form) })
  const j = (await r.json().catch(() => ({}))) as any
  if (r.ok) console.log(`WhatsApp ${what}: ok`)
  else console.log(`::warning::WhatsApp ${what}: Meta said ${r.status}, code ${j.error?.code ?? 'none'}, ${String(j.error?.message ?? '').slice(0, 200).replaceAll(token, '[key]').replaceAll(secret || '\0', '[key]')}`)
  return r.ok ? j : null
}

for (const k of ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN']) if (!env(k)) console.log(`::warning::${k} is not saved`)
await ask('number', env('WHATSAPP_PHONE_ID') + '?fields=id', token)
// Says in Meta's own words whether anything stops this number from sending.
const state = await ask('sending state', env('WHATSAPP_PHONE_ID') + '?fields=status,name_status,code_verification_status,quality_rating,account_mode,health_status', token)
const acct = await ask('account state', account + '?fields=account_review_status,business_verification_status,status,country,ownership_type', token)
if (acct) console.log('WhatsApp account: ' + JSON.stringify(acct))
if (state) console.log('WhatsApp state: ' + JSON.stringify({ ...state, id: undefined }))
const info = await ask('app secret', 'debug_token?input_token=' + encodeURIComponent(token), appKey)
if (info) console.log(`WhatsApp token: valid ${info.data?.is_valid}, right app ${info.data?.app_id === appId}, expires ${info.data?.expires_at ? new Date(info.data.expires_at * 1000).toISOString() : 'never'}, may ${(info.data?.scopes ?? []).join(' ')}`)
// Meta calls the address back at once, so the new keys must already be live there.
await new Promise((done) => setTimeout(done, 8000))
await ask('address for incoming messages', appId + '/subscriptions', appKey, { object: 'whatsapp_business_account', callback_url: env('APP_URL') + '/api/hooks/whatsapp', verify_token: env('WHATSAPP_VERIFY_TOKEN'), fields: 'messages' })
await ask('account linked to the app', account + '/subscribed_apps', token, {})
export {}
