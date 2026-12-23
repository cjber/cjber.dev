import type { ScanError } from '../../../functions/_lib/api'
import type { EvResult, Offer } from '../../../lib/ev/types'

// D1 caps bound parameters per statement and statements per batch; offers per source are few.
const BATCH = 50

export interface ScoredOffer {
  offer: Offer
  ev: EvResult | null
}

export async function startScan(db: D1Database, startedAt: string): Promise<number> {
  const row = await db.prepare('INSERT INTO scans (started_at) VALUES (?) RETURNING id').bind(startedAt).first<{ id: number }>()
  if (!row) throw new Error('could not record scan start')
  return row.id
}

export async function finishScan(
  db: D1Database,
  id: number,
  summary: { finishedAt: string; sources: number; offers: number; errors: ScanError[] },
): Promise<void> {
  await db
    .prepare('UPDATE scans SET finished_at = ?, sources = ?, offers = ?, errors = ? WHERE id = ?')
    .bind(summary.finishedAt, summary.sources, summary.offers, JSON.stringify(summary.errors), id)
    .run()
}

/** Content hashes per source, so an unchanged page skips the AI call. */
export async function storedHash(db: D1Database, source: string): Promise<string | null> {
  const row = await db.prepare('SELECT content_hash FROM scan_sources WHERE name = ?').bind(source).first<{ content_hash: string }>()
  return row?.content_hash ?? null
}

export async function saveHash(db: D1Database, source: string, hash: string, now: string): Promise<void> {
  await db
    .prepare(
      'INSERT INTO scan_sources (name, content_hash, checked_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET content_hash = excluded.content_hash, checked_at = excluded.checked_at',
    )
    .bind(source, hash, now)
    .run()
}

export async function activeOffers(db: D1Database, operator: string): Promise<Offer[]> {
  const { results } = await db.prepare('SELECT data FROM offers WHERE operator = ? AND active = 1').bind(operator).all<{ data: string }>()
  return results.map((r) => JSON.parse(r.data) as Offer)
}

/**
 * Writes one source's offers as active and seen now, then marks the operator's other offers
 * inactive. Only called with a non-empty set from a source read successfully, so a failed
 * fetch or an empty extraction never hides offers.
 */
export async function replaceOperatorOffers(db: D1Database, operator: string, scored: ScoredOffer[], now: string): Promise<void> {
  const upsert = db.prepare(
    `INSERT INTO offers (id, operator, data, ev, ev_value, first_seen, last_seen, active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO UPDATE SET operator = excluded.operator, data = excluded.data, ev = excluded.ev,
       ev_value = excluded.ev_value, last_seen = excluded.last_seen, active = 1`,
  )
  const statements = scored.map(({ offer, ev }) =>
    upsert.bind(offer.id, operator, JSON.stringify(offer), ev ? JSON.stringify(ev) : null, ev?.ev ?? null, now, now),
  )
  statements.push(db.prepare('UPDATE offers SET active = 0 WHERE operator = ? AND active = 1 AND last_seen < ?').bind(operator, now))
  for (let i = 0; i < statements.length; i += BATCH) await db.batch(statements.slice(i, i + BATCH))
}

/** Retires offers and hashes for operators no longer in the source list. */
export async function retireUnlisted(db: D1Database, listed: string[]): Promise<void> {
  const names = JSON.stringify(listed)
  await db.batch([
    db.prepare('UPDATE offers SET active = 0 WHERE active = 1 AND operator NOT IN (SELECT value FROM json_each(?))').bind(names),
    db.prepare('DELETE FROM scan_sources WHERE name NOT IN (SELECT value FROM json_each(?))').bind(names),
  ])
}
