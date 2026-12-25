import { evaluateOffer } from '../../../lib/ev/engine'
import { complianceWarnings } from '../../../lib/ev/rules'
import { SLOTS } from '../../../lib/ev/slots'
import type { Offer } from '../../../lib/ev/types'
import { EXTRACTOR_VERSION, extractRaw, toOffer } from './extract'
import { fetchPage } from './fetch-page'
import { SOURCES, type Source } from './sources'
import {
  activeOffers,
  finishScan,
  replaceOperatorOffers,
  retireUnlisted,
  saveHash,
  startScan,
  storedHash,
  type ScoredOffer,
} from './store'

const PROMO_CHARS = 15000
const TERMS_CHARS = 25000
const CONCURRENCY = 6

export interface SourceResult {
  source: string
  via?: 'fetch' | 'browser'
  unchanged?: boolean
  offers: number
  dropped: string[]
  error?: string
}

export function score(offer: Offer): ScoredOffer {
  const warnings = [...new Set([...offer.warnings, ...complianceWarnings(offer)])]
  const scored = { ...offer, warnings }
  try {
    return { offer: scored, ev: evaluateOffer(scored, { slots: SLOTS }) }
  } catch (e) {
    scored.warnings = [...warnings, `EV could not be computed: ${e instanceof Error ? e.message : String(e)}`]
    return { offer: scored, ev: null }
  }
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function scanSource(env: Env, source: Source): Promise<SourceResult> {
  const promo = await fetchPage(env.BROWSER, source.url, source.mode === 'browser', PROMO_CHARS)
  const terms = source.termsUrl ? await fetchPage(env.BROWSER, source.termsUrl, false, TERMS_CHARS) : undefined
  const now = new Date().toISOString()
  const reader = `${EXTRACTOR_VERSION}:`
  const hash = reader + (await sha256(`${promo.text}\n${terms?.text ?? ''}`))

  const stored = await storedHash(env.EV_DB, source.name)
  const unchanged = stored === hash
  const dropped: string[] = []
  let scored: ScoredOffer[]
  if (unchanged) {
    scored = (await activeOffers(env.EV_DB, source.name)).map(score)
  } else {
    const raw = await extractRaw(env.AI, source, promo.text, terms?.text)
    const sourceText = `${promo.text}\n${terms?.text ?? ''}`
    const byId = new Map<string, Offer>()
    for (const r of raw) {
      const v = toOffer(r, source, sourceText, now)
      if ('dropped' in v) dropped.push(v.dropped)
      else if ((byId.get(v.offer.id)?.confidence ?? -1) < v.offer.confidence) byId.set(v.offer.id, v.offer)
    }
    scored = [...byId.values()].map(score)
  }
  // An empty extraction is always an error, so a broken source shows in the scan row. It is never
  // cached and never retires active offers, which a model miss would otherwise do, unless an older
  // extractor read them: its misreadings are why the version changed, so they are not kept as terms.
  if (!scored.length) {
    const parts = ['no valid offers extracted']
    if ((await activeOffers(env.EV_DB, source.name)).length) {
      const current = stored?.startsWith(reader)
      if (!current) await replaceOperatorOffers(env.EV_DB, source.name, [], now)
      parts.push(current ? 'kept the active ones' : 'retired the ones an older extractor read')
    }
    if (dropped.length) parts.push(`Dropped: ${dropped.join(' ')}`)
    throw new Error(parts.join('; '))
  }
  await replaceOperatorOffers(env.EV_DB, source.name, scored, now)
  await saveHash(env.EV_DB, source.name, hash, now)
  return { source: source.name, via: promo.via, ...(unchanged && { unchanged }), offers: scored.length, dropped }
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async () => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker))
}

/** Scans the given sources (all by default) and records the run in scans. */
export async function runScan(env: Env, only?: string[]): Promise<{ scanId: number; results: SourceResult[] }> {
  const sources = only?.length ? SOURCES.filter((s) => only.includes(s.name)) : SOURCES
  const scanId = await startScan(env.EV_DB, new Date().toISOString())
  const results: SourceResult[] = []
  try {
    await pool(sources, CONCURRENCY, async (s) => {
      results.push(
        await scanSource(env, s).catch(
          (e: unknown): SourceResult => ({ source: s.name, offers: 0, dropped: [], error: e instanceof Error ? e.message : String(e) }),
        ),
      )
    })
    if (!only?.length) await retireUnlisted(env.EV_DB, SOURCES.map((s) => s.name))
  } finally {
    await finishScan(env.EV_DB, scanId, {
      finishedAt: new Date().toISOString(),
      sources: results.filter((r) => !r.error).length,
      offers: results.reduce((n, r) => n + r.offers, 0),
      errors: results.filter((r) => r.error).map((r) => ({ source: r.source, error: r.error as string })),
    })
  }
  return { scanId, results }
}
