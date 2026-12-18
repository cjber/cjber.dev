// /api/ev: offers, scans and the claims ledger for the private /ev page. Every
// request needs a Cloudflare Access token for the one allowed user.
import type { Claim, ClaimStatus, EvResult, Offer } from '../../../lib/ev/types'
import { verifyAccess, type AccessEnv } from '../../_lib/access'
import type { ClaimsResponse, LedgerClaim, OffersResponse, ScanRow, ScansResponse } from '../../_lib/api'
import { parseClaim } from '../../_lib/claims'
import type { D1Database } from '../../_lib/d1'

export interface Env extends AccessEnv {
  EV_DB: D1Database
}

interface Context {
  request: Request
  env: Env
  params: { path?: string | string[] }
}

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: HEADERS })
const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers: { ...HEADERS, ...extra } })

interface OfferDbRow {
  data: string
  ev: string | null
  first_seen: string
  last_seen: string
}

interface ScanDbRow {
  id: number
  started_at: string
  finished_at: string | null
  sources: number
  offers: number
  errors: string
}

interface ClaimDbRow {
  id: string
  offer_id: string | null
  operator: string
  claimed_at: string
  deposit: number
  bonus: number
  cashout: number | null
  status: ClaimStatus
  notes: string
  expected_ev?: number | null
}

const toScan = (r: ScanDbRow): ScanRow => ({
  id: r.id,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  sources: r.sources,
  offers: r.offers,
  errors: JSON.parse(r.errors),
})

const toClaim = (r: ClaimDbRow): LedgerClaim => ({
  id: r.id,
  offerId: r.offer_id,
  operator: r.operator,
  claimedAt: r.claimed_at,
  deposit: r.deposit,
  bonus: r.bonus,
  cashout: r.cashout,
  status: r.status,
  notes: r.notes,
  expectedEv: r.expected_ev ?? null,
})

const CLAIM_SELECT = `SELECT c.*, o.ev_value AS expected_ev FROM claims c LEFT JOIN offers o ON o.id = c.offer_id`

async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

async function getOffers(db: D1Database): Promise<OffersResponse> {
  const [offers, scan] = await Promise.all([
    db
      .prepare('SELECT data, ev, first_seen, last_seen FROM offers WHERE active = 1 ORDER BY ev_value DESC NULLS LAST')
      .all<OfferDbRow>(),
    db.prepare('SELECT * FROM scans ORDER BY id DESC LIMIT 1').first<ScanDbRow>(),
  ])
  return {
    offers: offers.results.map((r) => ({
      offer: JSON.parse(r.data) as Offer,
      ev: r.ev ? (JSON.parse(r.ev) as EvResult) : null,
      firstSeen: r.first_seen,
      lastSeen: r.last_seen,
    })),
    lastScan: scan ? toScan(scan) : null,
  }
}

async function getScans(db: D1Database): Promise<ScansResponse> {
  const { results } = await db.prepare('SELECT * FROM scans ORDER BY id DESC LIMIT 20').all<ScanDbRow>()
  return { scans: results.map(toScan) }
}

async function getClaim(db: D1Database, id: string): Promise<LedgerClaim | null> {
  const row = await db.prepare(`${CLAIM_SELECT} WHERE c.id = ?`).bind(id).first<ClaimDbRow>()
  return row ? toClaim(row) : null
}

async function writeClaim(db: D1Database, claim: Claim, insert: boolean) {
  const values = [claim.offerId, claim.operator, claim.claimedAt, claim.deposit, claim.bonus, claim.cashout, claim.status, claim.notes]
  const sql = insert
    ? 'INSERT INTO claims (offer_id, operator, claimed_at, deposit, bonus, cashout, status, notes, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    : 'UPDATE claims SET offer_id = ?, operator = ?, claimed_at = ?, deposit = ?, bonus = ?, cashout = ?, status = ?, notes = ? WHERE id = ?'
  await db.prepare(sql).bind(...values, claim.id).run()
}

async function claims(request: Request, db: D1Database, id: string | undefined): Promise<Response> {
  if (id === undefined) {
    if (request.method === 'GET') {
      const { results } = await db.prepare(`${CLAIM_SELECT} ORDER BY c.claimed_at DESC`).all<ClaimDbRow>()
      return json({ claims: results.map(toClaim) } satisfies ClaimsResponse)
    }
    if (request.method === 'POST') {
      const parsed = parseClaim(await readBody(request))
      if (!parsed.ok) return fail(400, parsed.error)
      const claim = { id: crypto.randomUUID(), ...parsed.value }
      await writeClaim(db, claim, true)
      return json(await getClaim(db, claim.id), 201)
    }
    return fail(405, 'method not allowed', { Allow: 'GET, POST' })
  }

  if (request.method === 'PATCH') {
    const existing = await getClaim(db, id)
    if (!existing) return fail(404, 'claim not found')
    const parsed = parseClaim(await readBody(request), existing)
    if (!parsed.ok) return fail(400, parsed.error)
    await writeClaim(db, { id, ...parsed.value }, false)
    return json(await getClaim(db, id))
  }
  if (request.method === 'DELETE') {
    const { meta } = await db.prepare('DELETE FROM claims WHERE id = ?').bind(id).run()
    return meta.changes ? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } }) : fail(404, 'claim not found')
  }
  return fail(405, 'method not allowed', { Allow: 'PATCH, DELETE' })
}

export async function onRequest({ request, env, params }: Context): Promise<Response> {
  const auth = await verifyAccess(request, env)
  if (!auth.ok) return fail(auth.status, auth.error)

  // Writes must be same-origin JSON: a cross-site form cannot send that content type,
  // and a cross-site fetch with it needs a CORS preflight this API never answers.
  if (request.method !== 'GET' && request.method !== 'DELETE') {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return fail(415, 'expected application/json')
  }
  const origin = request.headers.get('Origin')
  if (origin && request.method !== 'GET' && origin !== new URL(request.url).origin) return fail(403, 'cross-origin request')

  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : []
  const [resource, id, ...rest] = segments
  if (rest.length) return fail(404, 'not found')
  const db = env.EV_DB

  if (resource === 'claims') return claims(request, db, id)
  if (id !== undefined) return fail(404, 'not found')
  if (resource === 'offers' || resource === 'scans') {
    if (request.method !== 'GET') return fail(405, 'method not allowed', { Allow: 'GET' })
    return json(resource === 'offers' ? await getOffers(db) : await getScans(db))
  }
  return fail(404, 'not found')
}
