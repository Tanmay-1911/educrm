const enc = new TextEncoder()
const dec = new TextDecoder()

export const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const randomId = (bytes = 16) =>
  b64(crypto.getRandomValues(new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

export const sha256 = async (s: string) => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)))

export async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 100_000 }, key, 256))
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Encrypts personal data and makes keyed lookup hashes. Keys come from Worker secrets, never the database. */
export async function vault(dataKeyB64: string) {
  const raw = unb64(dataKeyB64)
  if (raw.length !== 32) throw new Error('DATA_KEY must be 32 random bytes in base64')
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey'])
  const params = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) })
  const aes = await crypto.subtle.deriveKey(params('encrypt'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const mac = await crypto.subtle.deriveKey(params('lookup'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'])
  return {
    async seal(text: string) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      return b64(iv) + '.' + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, enc.encode(text)))
    },
    async open(sealed: string) {
      const [iv, data] = sealed.split('.')
      return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, aes, unb64(data)))
    },
    async lookup(text: string) {
      return b64(await crypto.subtle.sign('HMAC', mac, enc.encode(text)))
    },
  }
}
export type Vault = Awaited<ReturnType<typeof vault>>

const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
export const hmacSign = async (secret: string, text: string) => b64(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(text)))
export async function hmacVerify(secret: string, text: string, sig: string) {
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64(sig), enc.encode(text))
  } catch {
    return false
  }
}

/** The exact text a device signs for each request. */
export const signingText = (method: string, pathAndQuery: string, ts: string, nonce: string, bodyHash: string) =>
  [method, pathAndQuery, ts, nonce, bodyHash].join('\n')

export async function verifyDevice(publicJwk: string, text: string, sig: string) {
  try {
    const key = await crypto.subtle.importKey('jwk', JSON.parse(publicJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(sig), enc.encode(text))
  } catch {
    return false
  }
}
