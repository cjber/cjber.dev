import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { EXTRACTOR_VERSION, type RawOffer } from '../src/extract'
import { runScan } from '../src/scan'

const SOURCE = 'Sky Vegas'
const terms =
  'New customers only. Deposit £10 and get a 100% bonus up to £50. 10x wagering on the bonus. Max bet £5. Bonus expires after 30 days. Slots contribute 100%.'
const page = `<html><body><p>${terms}</p><p>${'Play responsibly. '.repeat(100)}</p></body></html>`

const offer: RawOffer = {
  title: '100% up to £50', excludedAs: null, forGreatBritain: true, depositRequired: true, reward: 'match', newCustomersOnly: true, minDeposit: 10, qualifyingStake: null, matchPercent: 100, maxBonus: 50,
  freeSpinsCount: null, freeSpinsPerDay: null, freeSpinsDays: null, freeSpinsValue: null, freeSpinsCoinSize: null, freeSpinsLines: null, freeSpinsGame: null, cashbackPercent: null, cashbackMax: null,
  wageringMultiplier: 10, wageringOn: 'bonus', noWageringQuote: null, bonusType: 'non_sticky', maxBet: 5, maxCashout: null,
  expiryDays: 30, eligibleGames: null, excludedGames: null, products: ['casino'], slotWeightingPct: 100, ukgcLicence: null,
  rawTerms: 'Deposit £10 and get a 100% bonus up to £50.', confidence: 0.9,
}

/** In-memory D1 that answers the few statements store.ts sends. */
class FakeDb {
  offers = new Map<string, { operator: string; data: string; active: number; lastSeen: string }>()
  hashes = new Map<string, string>()
  scans: { id: number; finishedAt?: string; errors?: string }[] = []

  prepare(sql: string) {
    const bind = (...a: unknown[]) => ({
      sql,
      first: async () => this.first(sql, a),
      all: async () => ({ results: this.all(sql, a) }),
      run: async () => this.run(sql, a),
    })
    return { bind, first: () => bind().first() }
  }

  async batch(statements: { run: () => Promise<void> }[]) {
    for (const s of statements) await s.run()
  }

  private first(sql: string, a: unknown[]) {
    if (sql.startsWith('INSERT INTO scans')) {
      this.scans.push({ id: this.scans.length + 1 })
      return { id: this.scans.length }
    }
    if (sql.startsWith('SELECT content_hash')) {
      const h = this.hashes.get(a[0] as string)
      return h ? { content_hash: h } : null
    }
    throw new Error(`unexpected first: ${sql}`)
  }

  private all(sql: string, a: unknown[]) {
    if (!sql.startsWith('SELECT data FROM offers')) throw new Error(`unexpected all: ${sql}`)
    return [...this.offers.values()].filter((o) => o.operator === a[0] && o.active).map((o) => ({ data: o.data }))
  }

  private run(sql: string, a: unknown[]) {
    if (sql.startsWith('UPDATE scans')) {
      const scan = this.scans.find((s) => s.id === a[4])
      if (scan) Object.assign(scan, { finishedAt: a[0], errors: a[3] })
    } else if (sql.startsWith('INSERT INTO scan_sources')) this.hashes.set(a[0] as string, a[1] as string)
    else if (sql.startsWith('INSERT INTO offers')) this.offers.set(a[0] as string, { operator: a[1] as string, data: a[2] as string, active: 1, lastSeen: a[6] as string })
    else if (sql.startsWith('UPDATE offers SET active = 0 WHERE active = 1 AND operator NOT IN')) {
      const listed = JSON.parse(a[0] as string) as string[]
      for (const o of this.offers.values()) if (o.active && !listed.includes(o.operator)) o.active = 0
    } else if (sql.startsWith('UPDATE offers SET active = 0')) {
      for (const o of this.offers.values()) if (o.operator === a[0] && o.lastSeen < (a[1] as string)) o.active = 0
    } else if (sql.startsWith('DELETE FROM scan_sources WHERE name NOT IN')) {
      const listed = JSON.parse(a[0] as string) as string[]
      for (const name of this.hashes.keys()) if (!listed.includes(name)) this.hashes.delete(name)
    } else throw new Error(`unexpected run: ${sql}`)
  }
}

let db: FakeDb
let aiOffers: RawOffer[]
let aiCalls: number
const realFetch = globalThis.fetch

function env(): Env {
  const ai = { run: async () => (aiCalls++, { response: { offers: aiOffers } }) }
  const browser = { script: async () => { throw new Error('no browser in tests') } }
  return { EV_DB: db, AI: ai, BROWSER: browser } as unknown as Env
}

beforeEach(() => {
  db = new FakeDb()
  aiOffers = [offer]
  aiCalls = 0
  globalThis.fetch = async () => new Response(page)
})

afterEach(() => {
  globalThis.fetch = realFetch
})

test('a good extraction is stored, hashed and reused while the page is unchanged', async () => {
  const first = await runScan(env(), [SOURCE])
  assert.equal(first.results[0].offers, 1)
  assert.equal(db.hashes.size, 1)
  const second = await runScan(env(), [SOURCE])
  assert.equal(second.results[0].unchanged, true)
  assert.equal(aiCalls, 1)
})

test('an empty extraction keeps the active offers and is not hashed', async () => {
  await runScan(env(), [SOURCE])
  const before = `${EXTRACTOR_VERSION}:other page`
  db.hashes.set(SOURCE, before)
  aiOffers = []
  const { results } = await runScan(env(), [SOURCE])
  assert.match(results[0].error ?? '', /no valid offers/)
  assert.equal([...db.offers.values()].filter((o) => o.active).length, 1)
  assert.equal(db.hashes.get(SOURCE), before)
})

test('offers that all fail validation count as an empty extraction', async () => {
  await runScan(env(), [SOURCE])
  db.hashes.set(SOURCE, `${EXTRACTOR_VERSION}:other page`)
  aiOffers = [{ ...offer, wageringOn: 'none' }]
  const { results } = await runScan(env(), [SOURCE])
  assert.match(results[0].error ?? '', /no valid offers.*wagering base not stated/)
  assert.equal([...db.offers.values()].filter((o) => o.active).length, 1)
})

test('offers an older extractor read are retired when the page gives none now', async () => {
  db.offers.set('old-1', { operator: SOURCE, data: '{}', active: 1, lastSeen: '2026-01-01T00:00:00.000Z' })
  db.hashes.set(SOURCE, 'hash without a version')
  aiOffers = [{ ...offer, excludedAs: 'in_shop' }]
  const { results } = await runScan(env(), [SOURCE])
  assert.match(results[0].error ?? '', /retired the ones an older extractor read.*in_shop/)
  assert.equal(db.offers.get('old-1')?.active, 0)
})

test('an empty extraction with no active offers is an error and is not hashed', async () => {
  aiOffers = []
  const { results } = await runScan(env(), [SOURCE])
  assert.match(results[0].error ?? '', /no valid offers extracted/)
  assert.equal(results[0].offers, 0)
  assert.equal(db.hashes.size, 0)
})

test('a full scan retires an unlisted operator, a limited scan does not', async () => {
  const gone = 'Gone Operator'
  db.offers.set('gone-1', { operator: gone, data: '{}', active: 1, lastSeen: '2026-01-01T00:00:00.000Z' })
  db.hashes.set(gone, 'stale-hash')

  await runScan(env(), [SOURCE])
  assert.equal(db.offers.get('gone-1')?.active, 1)
  assert.equal(db.hashes.get(gone), 'stale-hash')

  await runScan(env())
  assert.equal(db.offers.get('gone-1')?.active, 0)
  assert.equal(db.hashes.has(gone), false)
})

test('a failed source still finishes the scan row with its error', async () => {
  globalThis.fetch = async () => { throw new Error('network down') }
  const { scanId, results } = await runScan(env(), [SOURCE])
  assert.match(results[0].error ?? '', /network down/)
  const scan = db.scans.find((s) => s.id === scanId)
  assert.ok(scan?.finishedAt)
  assert.match(scan.errors ?? '', /network down/)
})
