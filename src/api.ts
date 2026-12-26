/** Signs every request with a key that lives in this browser and cannot be exported. */
interface DeviceKey { id: string; key: CryptoKey }

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))
const enc = new TextEncoder()

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('educrm', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('device')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const r = run(open.result.transaction('device', mode).objectStore('device'))
      r.onsuccess = () => { resolve(r.result); open.result.close() }
      r.onerror = () => reject(r.error)
    }
  })
}
let device: DeviceKey | null | undefined
const getDevice = async () => (device !== undefined ? device : (device = (await store<DeviceKey | undefined>('readonly', (s) => s.get('key')).catch(() => undefined)) ?? null))

export const outside = {
  get: () => sessionStorage.getItem('outside') === '1',
  set: (on: boolean) => sessionStorage.setItem('outside', on ? '1' : '0'),
}

export class ApiError extends Error {
  status: number
  gate?: string
  constructor(message: string, status: number, gate?: string) {
    super(message)
    this.status = status
    this.gate = gate
  }
}
export const onLocked = { run: (_: number) => {} }

export async function api<T = any>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const url = '/api' + path
  const body = data === undefined ? '' : JSON.stringify(data)
  const headers: Record<string, string> = {}
  if (body) headers['content-type'] = 'application/json'
  const d = await getDevice()
  if (d) {
    const ts = String(Date.now())
    const nonce = crypto.randomUUID()
    const hash = b64(await crypto.subtle.digest('SHA-256', enc.encode(body)))
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, d.key, enc.encode([method, url, ts, nonce, hash].join('\n')))
    Object.assign(headers, { 'x-device-id': d.id, 'x-device-ts': ts, 'x-device-nonce': nonce, 'x-device-sig': b64(sig) })
  }
  if (outside.get()) headers['x-demo-outside'] = '1'
  let res: Response
  try {
    res = await fetch(url, { method, headers, body: body || undefined })
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0)
  }
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (path !== '/me' && ((res.status === 401 && json.signin) || json.gate)) onLocked.run(res.status)
    throw new ApiError(json.error ?? 'Something went wrong. Please try again.', res.status, json.gate)
  }
  return json
}

export async function enrol(label: string, code: string) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const { id } = await api<{ id: string }>('/device/enrol', 'POST', { label, code, publicKey })
  device = { id, key: pair.privateKey }
  await store('readwrite', (s) => s.put(device, 'key'))
}
