import type { BonusType, Offer, OfferKind, WageringBase } from '../../../lib/ev/types'
import type { Source } from './sources'

export const MODEL = '@cf/openai/gpt-oss-120b'
/** Bump when the prompt or validation changes, so unchanged pages are extracted again. */
export const EXTRACTOR_VERSION = 3

const KINDS: OfferKind[] = ['deposit_match', 'free_spins', 'no_deposit', 'cashback', 'no_wager_spins']
const BASES: WageringBase[] = ['bonus', 'deposit_plus_bonus', 'winnings', 'none']
const BONUS_TYPES: BonusType[] = ['sticky', 'non_sticky', 'cash']
const PRODUCTS: Offer['products'] = ['casino', 'betting', 'bingo', 'lottery', 'poker']
/** Confidence ceiling for an offer scored on an assumed term; the UI flags offers below 0.7. */
const ASSUMED_TERM_CONFIDENCE = 0.6

/** One offer as the model returns it: flat, every key present, null when the text does not say. */
export interface RawOffer {
  title: string | null
  kind: string | null
  newCustomersOnly: boolean | null
  minDeposit: number | null
  matchPercent: number | null
  maxBonus: number | null
  freeSpinsCount: number | null
  freeSpinsValue: number | null
  freeSpinsGame: string | null
  cashbackPercent: number | null
  cashbackMax: number | null
  wageringMultiplier: number | null
  wageringOn: string | null
  noWageringQuote: string | null
  bonusType: string | null
  maxBet: number | null
  maxCashout: number | null
  expiryDays: number | null
  eligibleGames: string[] | null
  excludedGames: string[] | null
  products: string[] | null
  slotWeightingPct: number | null
  ukgcLicence: string | null
  rawTerms: string | null
  confidence: number | null
}

const num = { type: ['number', 'null'] }
const str = { type: ['string', 'null'] }
const strList = { type: ['array', 'null'], items: { type: 'string' } }

const OFFER_PROPERTIES = {
  title: str,
  kind: { type: ['string', 'null'], enum: [...KINDS, null] },
  newCustomersOnly: { type: ['boolean', 'null'] },
  minDeposit: num,
  matchPercent: num,
  maxBonus: num,
  freeSpinsCount: num,
  freeSpinsValue: num,
  freeSpinsGame: str,
  cashbackPercent: num,
  cashbackMax: num,
  wageringMultiplier: num,
  wageringOn: { type: ['string', 'null'], enum: [...BASES, null] },
  noWageringQuote: str,
  bonusType: { type: ['string', 'null'], enum: [...BONUS_TYPES, null] },
  maxBet: num,
  maxCashout: num,
  expiryDays: num,
  eligibleGames: strList,
  excludedGames: strList,
  products: { type: 'array', items: { type: 'string', enum: PRODUCTS } },
  slotWeightingPct: num,
  ukgcLicence: str,
  rawTerms: str,
  confidence: num,
}

const OFFER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: OFFER_PROPERTIES,
  required: Object.keys(OFFER_PROPERTIES),
}

export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { offers: { type: 'array', items: OFFER_SCHEMA } },
  required: ['offers'],
}

const SYSTEM = `You read UK online casino promotion pages and their terms and return the casino deposit offers they contain as JSON.

Rules:
- Only report numbers written in the text. If a term is not stated, return null for it. Never guess, estimate or use typical values.
- Money is GBP. 10p is 0.1, and so is 0.10p, a common misprint of £0.10. Skip offers priced in another currency or only for customers outside Great Britain.
- kind depends first on whether the customer must deposit. If not, it is no_deposit, whatever the reward: an operator can list no-deposit spins beside spins that need a deposit, and they are separate offers.
- kind: deposit_match (a % match paid as bonus funds), free_spins (spins after a qualifying deposit, winnings wagered), no_deposit (no deposit needed), cashback (share of losses returned), no_wager_spins (spins after a qualifying deposit whose winnings are paid as cash).
- minDeposit is the smallest deposit that qualifies. When a new customer must deposit and spend or stake an amount and no separate minimum deposit is given, it is that amount. It is null for no_deposit.
- wageringMultiplier is the number before the x. wageringOn says what it multiplies: bonus, deposit_plus_bonus, winnings (spin winnings), or none for no wagering (multiplier 0). Staking the deposit to unlock the reward is a qualifying condition, not wagering on the reward.
- noWageringQuote: only when the text says the offer has no wagering or pays its winnings as cash; copy the few consecutive words that say so, character for character. Never join passages with an ellipsis, and never complete or reword them. Otherwise null.
- bonusType: sticky if the bonus can never be withdrawn, non_sticky if real money is played first and can be withdrawn before the bonus is used, cash if there is no restriction.
- freeSpinsValue is the full value of one spin in GBP, not the coin size or stake per line. expiryDays is how long the bonus or spins last after being credited.
- products lists every product the bonus or its wagering spans: casino, betting, bingo, lottery, poker. Return an empty list if the text does not say.
- slotWeightingPct is the share of slot stakes that count towards wagering, 0-100.
- ukgcLicence is the Gambling Commission account number if printed.
- rawTerms quotes verbatim the sentences the numbers came from, at most 1500 characters.
- confidence is 0-1: how sure you are that every number is right.
- Skip sports betting offers, poker tournaments, prize draws and offers for existing customers that need no deposit decision. Return {"offers": []} if there are none.`

export function buildMessages(source: Source, promoText: string, termsText: string | undefined) {
  const parts = [`Operator: ${source.name}`, `Promotions page (${source.url}):`, promoText]
  if (termsText) parts.push(`Offer terms (${source.termsUrl}):`, termsText)
  return [
    { role: 'system' as const, content: SYSTEM },
    { role: 'user' as const, content: parts.join('\n\n') },
  ]
}

/** The JSON object from a Workers AI chat response, which arrives in one of several shapes. */
export function parseAiJson(res: unknown): unknown {
  const r = res as { response?: unknown; choices?: { message?: { content?: unknown } }[] }
  const payload = r?.response ?? r?.choices?.[0]?.message?.content
  if (payload && typeof payload === 'object') return payload
  if (typeof payload === 'string') return JSON.parse(payload)
  throw new Error('AI response had no JSON payload')
}

export async function extractRaw(ai: Ai, source: Source, promoText: string, termsText?: string): Promise<RawOffer[]> {
  const res = await ai.run(MODEL, {
    messages: buildMessages(source, promoText, termsText),
    response_format: { type: 'json_schema', json_schema: { name: 'offers', schema: RESPONSE_SCHEMA, strict: true } },
    reasoning_effort: 'medium',
    max_tokens: 8000,
  })
  const parsed = parseAiJson(res) as { offers?: unknown }
  if (!Array.isArray(parsed.offers)) throw new Error('AI response had no offers array')
  return parsed.offers as RawOffer[]
}

/**
 * True when n is written in the text, as an integer, with pence, with a thousands comma or
 * in pence notation. The model is told not to invent numbers; this checks it did not.
 */
export function mentioned(text: string, n: number): boolean {
  const forms = new Set<string>([String(n), n.toFixed(2), n.toLocaleString('en-GB')])
  if (n > 0 && n < 1) forms.add(`${Math.round(n * 100)}p`)
  for (const f of forms) {
    const escaped = f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|[^0-9.,])${escaped}(?![0-9]|[.,][0-9])`).test(text)) return true
  }
  return false
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function names(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  const list = v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 80))
  return list.length ? list.slice(0, 50) : undefined
}

export type Validated = { offer: Offer } | { dropped: string }

/**
 * Turns a model offer into a contract Offer. Every number must be in range and written in the
 * source text. An optional field that fails is dropped with a warning; a required one drops the offer.
 */
export function toOffer(raw: RawOffer, source: Source, sourceText: string, now: string): Validated {
  const warnings: string[] = []
  let penalty = 0
  const warn = (msg: string) => {
    warnings.push(msg)
    penalty += 0.1
  }
  const field = (name: string, v: unknown, min: number, max: number): number | undefined => {
    if (v === null || v === undefined) return undefined
    if (!isNum(v) || v < min || v > max) {
      warn(`${name} ${String(v)} is outside ${min}-${max}; ignored.`)
      return undefined
    }
    if (!mentioned(sourceText, v)) {
      warn(`${name} ${v} does not appear in the page text; ignored.`)
      return undefined
    }
    return v
  }

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : ''
  if (!title) return { dropped: 'no title' }
  const kind = KINDS.find((k) => k === raw.kind)
  const drop = (reason: string): Validated => ({ dropped: [`${title}: ${reason}.`, ...warnings].join(' ') })
  if (!kind) return drop(`unknown kind ${String(raw.kind)}`)

  let minDeposit = field('minDeposit', raw.minDeposit, 0, 1000)
  if (minDeposit === undefined && kind === 'no_deposit') minDeposit = 0
  if (minDeposit === undefined) return drop('minimum deposit not stated')

  // A stated multiplier always wins over a 'none' base or a no-wager kind; no wagering at all
  // needs the page's own sentence saying so, as a wrong 'none' turns a wagered bonus into cash.
  const pageText = squash(sourceText)
  const on = BASES.find((b) => b === raw.wageringOn)
  const multiplier = raw.wageringMultiplier === 0 ? undefined : field('wageringMultiplier', raw.wageringMultiplier, 1, 200)
  let wagering: Offer['wagering']
  if (multiplier !== undefined) {
    if (kind === 'no_wager_spins') return drop(`no-wager spins but the page states ${multiplier}x wagering`)
    if (!on || on === 'none') return drop('wagering base not stated')
    wagering = { multiplier, on }
  } else {
    // Case is ignored: a quote that starts mid-sentence is often given a new capital or loses one.
    const quote = squash(raw.noWageringQuote ?? '').toLowerCase()
    if (!quote || !pageText.toLowerCase().includes(quote)) return drop('wagering not stated')
    wagering = { multiplier: 0, on: 'none' }
  }

  const matchPercent = field('matchPercent', raw.matchPercent, 1, 1000)
  const maxBonus = field('maxBonus', raw.maxBonus, 0, 10000)
  const count = field('freeSpinsCount', raw.freeSpinsCount, 1, 2000)
  const value = field('freeSpinsValue', raw.freeSpinsValue, 0.01, 10)
  const freeSpins =
    count !== undefined && value !== undefined
      ? { count, valuePerSpin: value, ...(raw.freeSpinsGame?.trim() ? { game: raw.freeSpinsGame.trim().slice(0, 80) } : {}) }
      : undefined
  if (count !== undefined && value === undefined) warn('Spin value not stated; spins left out of the offer.')
  const cbPercent = field('cashbackPercent', raw.cashbackPercent, 0.1, 100)
  const cbMax = field('cashbackMax', raw.cashbackMax, 0, 10000)
  const cashback = cbPercent !== undefined ? { percent: cbPercent, ...(cbMax !== undefined ? { max: cbMax } : {}) } : undefined

  if (kind === 'deposit_match' && matchPercent === undefined) return drop('match percent not stated')
  if ((kind === 'free_spins' || kind === 'no_wager_spins') && !freeSpins) return drop('spin count or value not stated')
  if (kind === 'cashback' && !cashback) return drop('cashback percent not stated')

  let bonusType = BONUS_TYPES.find((b) => b === raw.bonusType)
  if (!bonusType) {
    bonusType = wagering.multiplier === 0 ? 'cash' : 'sticky'
    warn(
      bonusType === 'cash'
        ? 'Bonus type not stated; assumed cash as there is no wagering.'
        : 'Bonus type not stated; assumed sticky, the less favourable reading.',
    )
  }
  let slotWeightingPct = field('slotWeightingPct', raw.slotWeightingPct, 0, 100)
  let confidenceCap = 1
  if (slotWeightingPct === undefined) {
    // The engine needs a number; 100% is the most favourable one, so the offer is flagged.
    slotWeightingPct = 100
    confidenceCap = ASSUMED_TERM_CONFIDENCE
    warn('Slot wagering contribution not stated; assumed 100%, the most favourable reading, so the EV may be overstated.')
  }
  let products = PRODUCTS.filter((p) => raw.products?.includes(p))
  if (!products.length) {
    products = ['casino']
    warn('Terms do not say which products the offer covers; assumed casino only.')
  }
  const newCustomersOnly = typeof raw.newCustomersOnly === 'boolean' ? raw.newCustomersOnly : true
  if (typeof raw.newCustomersOnly !== 'boolean') warn('Eligibility not stated; assumed new customers only.')

  const ukgcLicence = raw.ukgcLicence?.replace(/\D/g, '')
  // Shown as a verbatim quote, so only sentences found in the page are kept.
  const quoted = (raw.rawTerms ?? '').split(/(?<=[.!?])\s+|\n+/).map(squash).filter(Boolean)
  const verbatim = quoted.filter((s) => pageText.includes(s))
  const rawTerms = verbatim.join(' ').slice(0, 2000)
  if (verbatim.length < quoted.length) warn('Some quoted terms do not appear in the page; left out.')
  if (!rawTerms) warn('No verbatim terms returned.')
  const modelConfidence = isNum(raw.confidence) ? Math.min(1, Math.max(0, raw.confidence)) : 0.5

  const offer: Offer = {
    id: [slug(source.name), kind, minDeposit, matchPercent, maxBonus, freeSpins?.count, wagering.multiplier]
      .filter((p) => p !== undefined)
      .join('-'),
    operator: source.name,
    operatorUrl: new URL(source.url).origin,
    ...(ukgcLicence && ukgcLicence.length >= 3 && ukgcLicence.length <= 6 && sourceText.includes(ukgcLicence) ? { ukgcLicence } : {}),
    title,
    sourceUrl: source.url,
    ...(source.termsUrl ? { termsUrl: source.termsUrl } : {}),
    kind,
    newCustomersOnly,
    minDeposit,
    ...(matchPercent !== undefined ? { matchPercent } : {}),
    ...(maxBonus !== undefined ? { maxBonus } : {}),
    ...(freeSpins ? { freeSpins } : {}),
    ...(cashback ? { cashback } : {}),
    wagering,
    bonusType,
    ...optional('maxBet', field('maxBet', raw.maxBet, 0.01, 100)),
    ...optional('maxCashout', field('maxCashout', raw.maxCashout, 1, 100000)),
    ...optional('expiryDays', field('expiryDays', raw.expiryDays, 1, 365)),
    ...optional('eligibleGames', names(raw.eligibleGames)),
    ...optional('excludedGames', names(raw.excludedGames)),
    products,
    slotWeightingPct,
    rawTerms,
    extractedAt: now,
    confidence: 0,
    warnings,
  }
  offer.confidence = Math.max(0, +Math.min(confidenceCap, modelConfidence - penalty).toFixed(2))
  return { offer }
}

/** Whitespace collapsed to single spaces, so a quote matches across the page's line breaks. */
function squash(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function optional<K extends string, V>(key: K, v: V | undefined): Partial<Record<K, V>> {
  return v === undefined ? {} : ({ [key]: v } as Record<K, V>)
}
