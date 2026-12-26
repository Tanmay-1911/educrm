/** Turns user input into +91XXXXXXXXXX (or another + number). Returns null if it is not a phone number. */
export function normalPhone(input: string): string | null {
  const plus = input.trim().startsWith('+')
  const d = input.replace(/\D/g, '')
  if (!plus && d.length === 10 && /^[6-9]/.test(d)) return '+91' + d
  if (!plus && d.length === 11 && /^0[6-9]/.test(d)) return '+91' + d.slice(1)
  if (d.length === 12 && /^91[6-9]/.test(d)) return '+' + d
  if (plus && !d.startsWith('91') && d.length >= 8 && d.length <= 15) return '+' + d
  return null
}
export function normalEmail(input: string): string | null {
  const e = input.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null
}

export const maskPhone = (p: string) => p.slice(0, 3) + ' •••••• ' + p.slice(-2)
export const maskEmail = (e: string) => e[0] + '•••••@' + e.split('@')[1]

/** Hides phone numbers and emails typed inside a message, so chat text cannot leak a contact. */
export function redact(text: string) {
  return text
    .replace(/[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}/g, '[email hidden]')
    .replace(/\+?\d(?:[\s().-]{0,3}\d){9,14}/g, '[number hidden]')
}
