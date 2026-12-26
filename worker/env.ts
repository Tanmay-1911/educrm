import type { Vault } from './crypto.ts'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  DATA_KEY: string
  GATEWAY_SECRET: string
  REVIEWER_CODE?: string
  DEMO_MODE?: string
}
export type Role = 'counsellor' | 'lead' | 'manager'
export interface User { id: string; name: string; email: string; role: Role; team_id: string | null }
export type Gate = 'ok' | 'unregistered' | 'pending' | 'revoked' | 'network'
export interface Session { user: User; tokenHash: string; deviceId: string | null; deviceLabel: string | null; gate: Gate; ip: string; reviewer: boolean }
export type App = { Bindings: Env; Variables: { s: Session; vault: Vault } }
export const demo = (env: Env) => env.DEMO_MODE === 'true'
export const MIN = 60_000
export const DAY = 86_400_000
