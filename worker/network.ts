function parse(ip: string): { v: 4 | 6; n: bigint } | null {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const p = ip.split('.').map(Number)
    return p.every((x) => x <= 255) ? { v: 4, n: p.reduce((a, x) => (a << 8n) | BigInt(x), 0n) } : null
  }
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(':')) return null
  const halves = ip.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves[1] ? halves[1].split(':') : []
  const gap = 8 - head.length - tail.length
  if (halves.length === 1 ? gap !== 0 : gap < 1) return null
  const parts = [...head, ...Array(gap).fill('0'), ...tail]
  if (!parts.every((x) => /^[0-9a-f]{1,4}$/i.test(x))) return null
  return { v: 6, n: parts.reduce((a, x) => (a << 16n) | BigInt('0x' + x), 0n) }
}

function parseCidr(cidr: string) {
  const [ip, len, extra] = cidr.trim().split('/')
  const a = parse(ip)
  if (!a || extra !== undefined || (len !== undefined && !/^\d{1,3}$/.test(len))) return null
  const max = a.v === 4 ? 32 : 128
  const bits = len === undefined ? max : Number(len)
  return bits <= max ? { ...a, shift: BigInt(max - bits), bits } : null
}

/** Refuses ranges so wide that they would open the CRM to a large part of the internet. */
export const validCidr = (cidr: string) => {
  const c = parseCidr(cidr)
  return !!c && c.bits >= (c.v === 4 ? 16 : 32)
}

export function inCidr(ip: string, cidr: string) {
  const a = parse(ip)
  const c = parseCidr(cidr)
  return !!a && !!c && a.v === c.v && a.n >> c.shift === c.n >> c.shift
}
