import { CLAIM_STATUSES, type Claim, type ClaimStatus } from '../../lib/ev/types'
import type { ClaimInput } from './api'

const MAX_MONEY = 1_000_000
const FIELDS = new Set(['offerId', 'operator', 'claimedAt', 'deposit', 'bonus', 'cashout', 'status', 'notes', 'expectedEv'])

type Parsed = { ok: true; value: ClaimInput } | { ok: false; error: string }

function money(value: unknown, field: string): number | string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_MONEY) {
    return `${field} must be a number from 0 to ${MAX_MONEY}`
  }
  return Math.round(value * 100) / 100
}

/**
 * Validates a claim body. With `base` (PATCH) every field is optional and
 * overrides the stored claim; without it (POST) operator, deposit and status are required.
 */
export function parseClaim(body: unknown, base?: Claim): Parsed {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'body must be a JSON object' }
  const input = body as Record<string, unknown>
  const unknown = Object.keys(input).filter((k) => !FIELDS.has(k))
  if (unknown.length) return { ok: false, error: `unknown fields: ${unknown.join(', ')}` }
  for (const field of ['operator', 'deposit', 'status'] as const) {
    if (!base && input[field] === undefined) return { ok: false, error: `${field} is required` }
  }

  const value: ClaimInput = base
    ? { offerId: base.offerId, operator: base.operator, claimedAt: base.claimedAt, deposit: base.deposit, bonus: base.bonus, cashout: base.cashout, status: base.status, notes: base.notes, expectedEv: base.expectedEv }
    : { offerId: null, operator: '', claimedAt: new Date().toISOString(), deposit: 0, bonus: 0, cashout: null, status: 'planned', notes: '', expectedEv: null }

  if (input.offerId !== undefined) {
    if (input.offerId !== null && (typeof input.offerId !== 'string' || !input.offerId.trim() || input.offerId.length > 200)) {
      return { ok: false, error: 'offerId must be null or a string of up to 200 characters' }
    }
    value.offerId = input.offerId === null ? null : input.offerId.trim()
  }
  if (input.operator !== undefined) {
    if (typeof input.operator !== 'string' || !input.operator.trim() || input.operator.length > 100) {
      return { ok: false, error: 'operator must be a non-empty string of up to 100 characters' }
    }
    value.operator = input.operator.trim()
  }
  if (input.claimedAt !== undefined) {
    if (typeof input.claimedAt !== 'string' || Number.isNaN(Date.parse(input.claimedAt))) {
      return { ok: false, error: 'claimedAt must be an ISO date' }
    }
    value.claimedAt = new Date(input.claimedAt).toISOString()
  }
  for (const field of ['deposit', 'bonus'] as const) {
    if (input[field] === undefined) continue
    const parsed = money(input[field], field)
    if (typeof parsed === 'string') return { ok: false, error: parsed }
    value[field] = parsed
  }
  if (input.cashout !== undefined) {
    if (input.cashout === null) value.cashout = null
    else {
      const parsed = money(input.cashout, 'cashout')
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      value.cashout = parsed
    }
  }
  if (input.status !== undefined) {
    if (!(CLAIM_STATUSES as readonly unknown[]).includes(input.status)) {
      return { ok: false, error: `status must be one of ${CLAIM_STATUSES.join(', ')}` }
    }
    value.status = input.status as ClaimStatus
  }
  if (input.notes !== undefined) {
    if (typeof input.notes !== 'string' || input.notes.length > 2000) return { ok: false, error: 'notes must be a string of up to 2000 characters' }
    value.notes = input.notes
  }
  if (input.expectedEv !== undefined) {
    // EV can be negative, so this is not a money() field.
    const ev = input.expectedEv
    if (ev !== null && (typeof ev !== 'number' || !Number.isFinite(ev) || Math.abs(ev) > MAX_MONEY)) {
      return { ok: false, error: `expectedEv must be null or a number from -${MAX_MONEY} to ${MAX_MONEY}` }
    }
    value.expectedEv = ev === null ? null : Math.round(ev * 100) / 100
  }
  return { ok: true, value }
}
