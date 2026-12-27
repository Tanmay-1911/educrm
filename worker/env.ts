import type { Vault } from './crypto.ts'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  DATA_KEY: string
  GATEWAY_SECRET: string
  REVIEWER_CODE?: string
  DEMO_MODE?: string
  EMAIL_SCRIPT_URL?: string
  EMAIL_SCRIPT_SECRET?: string
  WHATSAPP_TOKEN?: string
  WHATSAPP_PHONE_ID?: string
  WHATSAPP_APP_SECRET?: string
  WHATSAPP_VERIFY_TOKEN?: string
  WHATSAPP_API?: string
  SMS_USER?: string
  SMS_PASSWORD?: string
  SMS_SIGNING_KEY?: string
  /** Numbers the demo may text first, separated by commas. */
  SMS_NUMBERS?: string
  /** SIM slot on a phone with two SIMs, 1 or 2. */
  SMS_SIM?: string
  SMS_API?: string
  EXOTEL_SID?: string
  EXOTEL_KEY?: string
  EXOTEL_TOKEN?: string
  /** The Exotel number that both people see. */
  EXOTEL_NUMBER?: string
  /** The phone that rings first, on the counsellor's side. */
  COUNSELLOR_PHONE?: string
  EXOTEL_API?: string
  /** This app's own address, for call reports. */
  APP_URL?: string
}
export type Role = 'counsellor' | 'lead' | 'manager'
export interface User { id: string; name: string; email: string; role: Role; team_id: string | null }
export type Gate = 'ok' | 'unregistered' | 'pending' | 'revoked' | 'network'
export interface Session { user: User; tokenHash: string; deviceId: string | null; deviceLabel: string | null; gate: Gate; ip: string; reviewer: boolean }
export type App = { Bindings: Env; Variables: { s: Session; vault: Vault } }
export const demo = (env: Env) => env.DEMO_MODE === 'true'
export const MIN = 60_000
export const DAY = 86_400_000
