import type { BonusType, Offer, OfferKind, WageringBase } from '../../../lib/ev/types'
import type { Source } from './sources'

export const MODEL = '@cf/openai/gpt-oss-120b'
/** Bump when the prompt or validation changes, so unchanged pages are extracted again. */
export const EXTRACTOR_VERSION = 7

/** What the offer pays. The model reports this and depositRequired separately; toOffer derives the offer's kind from them. */
const REWARDS = ['match', 'spins', 'money', 'cashback'] as const
/** Offers this site does not score. The model names the group rather than leaving the offer out, which it does unreliably. */
const EXCLUDED = ['sports_betting', 'live_casino_table_or_bingo', 'tournament', 'random_prize', 'refer_a_friend', 'in_shop', 'existing_customers_without_deposit'] as const
const BASES: WageringBase[] = ['bonus', 'deposit', 'deposit_plus_bonus', 'winnings', 'none']
const BONUS_TYPES: BonusType[] = ['sticky', 'non_sticky', 'cash']
const PRODUCTS: Offer['products'] = ['casino', 'betting', 'bingo', 'lottery', 'poker']
/** Confidence ceiling for an offer scored on an assumed term; the UI flags offers below 0.7. */
const ASSUMED_TERM_CONFIDENCE = 0.6

/** One offer as the model returns it: flat, every key present, null when the text does not say. */
export interface RawOffer {
  title: string | null
  excludedAs: string | null
  forGreatBritain: boolean | null
  depositRequired: boolean | null
  reward: string | null
  newCustomersOnly: boolean | null
  minDeposit: number | null
  qualifyingStake: number | null
  matchPercent: number | null
  maxBonus: number | null
  freeSpinsCount: number | null
  freeSpinsPerDay: number | null
  freeSpinsDays: number | null
  freeSpinsValue: number | null
  freeSpinsCoinSize: number | null
  freeSpinsLines: number | null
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
  excludedAs: { type: ['string', 'null'], enum: [...EXCLUDED, null] },
  forGreatBritain: { type: ['boolean', 'null'] },
  depositRequired: { type: ['boolean', 'null'] },
  reward: { type: ['string', 'null'], enum: [...REWARDS, null] },
  newCustomersOnly: { type: ['boolean', 'null'] },
  minDeposit: num,
  qualifyingStake: num,
  matchPercent: num,
  maxBonus: num,
  freeSpinsCount: num,
  freeSpinsPerDay: num,
  freeSpinsDays: num,
  freeSpinsValue: num,
  freeSpinsCoinSize: num,
  freeSpinsLines: num,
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
- Each offer takes only terms the text gives for that offer or for every offer. A spin value, multiplier or cap printed for one offer is not evidence for another: return null there. One offer's terms are often split between its description and its small print, so read both before returning null.
- Money is GBP. 10p is 0.1. Text such as 0.10p or £0.10p is a common misprint of £0.10, so it is also 0.1.
- excludedAs: the group the offer belongs to, null when it is in none. sports_betting; live_casino_table_or_bingo (bonuses for live casino, table games or bingo rather than slots); tournament (poker or slot tournaments); random_prize (prize draws, and free games or wheels where chance decides whether the customer gets the reward or how much of it; a stated number of free spins every qualifying customer gets is not in this group); refer_a_friend (any reward that needs a referral, for the referrer or the friend); in_shop (every reward of a promotion for signing up, depositing or betting in a betting shop, or for a card or account opened there, including its online spins); existing_customers_without_deposit (offers for existing customers that need no deposit decision).
- forGreatBritain: false when the terms this offer's numbers come from are for customers outside Great Britain: they sit under a heading such as "players under MGA license only", or are priced in another currency. True otherwise. Where a page gives one set of terms for Great Britain and another for the rest of the world, each set is its own offer.
- Spins given without a deposit and spins that need a deposit are separate offers, even when one promotion lists both.
- When one promotion gives both bonus funds and free spins, return two offers, one with reward match or money and one with reward spins, each with its own wagering.
- depositRequired: true when the customer must deposit, or stake their own money, to receive the reward; false when the text gives the reward without either; null when the text does not say.
- reward: match (bonus funds worth a % of the deposit, such as 100% up to £25), spins (free spins), money (a fixed amount of bonus funds or cash that is not a % of the deposit), cashback (share of losses returned).
- minDeposit is the smallest deposit that qualifies. It is null when none is given, when any deposit qualifies, and when depositRequired is false. A minimum the terms set for every deposit bonus applies to each offer that gives none of its own.
- qualifyingStake is what the customer must stake to receive the reward, in GBP. "Deposit and wager £10 to get 50 spins" or "wager your £10 deposit 1x to receive the spins" is qualifyingStake 10 with no wagering multiplier: wageringMultiplier is only what must be wagered after receiving the reward, before the reward or its winnings can be withdrawn.
- wageringMultiplier is the number before the x. wageringOn says what it multiplies: deposit (the deposit alone), bonus, deposit_plus_bonus (only when the text says both), winnings (spin winnings), or none for no wagering (multiplier 0). Staking the deposit to unlock the reward is a qualifying condition, not wagering on the reward: when the winnings then carry no wagering, it is 0 and none.
- noWageringQuote: only when the text says the offer has no wagering, or that its winnings are paid as cash, into the cash balance or withdrawable at once; copy the fewest consecutive words that say so, character for character, from one place in the text. Never join passages with an ellipsis, and never complete or reword them. Null when the text is silent about wagering: silence is not a statement that there is none.
- bonusType: sticky if the bonus can never be withdrawn, non_sticky if real money is played first and can be withdrawn before the bonus is used, cash if there is no restriction. Return null unless the text says whether the bonus itself can be withdrawn or real money is played first.
- freeSpinsCount is every spin the customer receives for depositing and staking once at the minimum. Spins that need another deposit or stake do not count, nor do extra spins for a larger deposit. The title must describe the same.
- freeSpinsPerDay and freeSpinsDays are for spins released day by day after that one deposit and stake: 20 a day for 5 days is freeSpinsPerDay 20 and freeSpinsDays 5, and freeSpinsCount is the total if the text prints it, otherwise null. Both are null when the spins arrive all at once or a later day needs another deposit or stake.
- freeSpinsValue is the full value of one spin in GBP: 10p, £0.10 and the misprint 0.10p are all 0.1. It is not the coin size or the stake per line. When the text gives those, fill freeSpinsCoinSize and freeSpinsLines as well: 1p coin size on 10 lines is 0.01 and 10. expiryDays is how long the bonus or spins last after being credited.
- maxBet is the highest stake per spin allowed while wagering, in GBP. It is null when the limit is a percentage of the bonus or winnings, even if a minimum or a cap in pounds is printed with it. maxCashout is the most a customer who qualifies for this offer can win or withdraw from the reward, such as "winnings capped at £100"; ignore a cap that covers only customers who never deposited, unless depositRequired is false.
- products lists every product the bonus or its wagering spans: casino, betting, bingo, lottery, poker. Return an empty list if the text does not say.
- slotWeightingPct is the share of slot stakes that count towards wagering, 0-100.
- ukgcLicence is the Gambling Commission account number if printed.
- rawTerms quotes verbatim the sentences the numbers came from, at most 1500 characters.
- confidence is 0-1: how sure you are that every number is right.
- Return {"offers": []} if there are none.`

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
  const drop = (reason: string): Validated => ({ dropped: [`${title}: ${reason}.`, ...warnings].join(' ') })
  if (raw.forGreatBritain === false) return drop('for customers outside Great Britain')
  if (raw.excludedAs) return drop(`not scored (${raw.excludedAs})`)
  // Bonus funds worth a stated % of the deposit are a match, though the model at times reports them as money.
  const reward = raw.reward === 'money' && raw.matchPercent ? 'match' : REWARDS.find((r) => r === raw.reward)
  if (!reward) return drop(`unknown reward ${String(raw.reward)}`)

  let minDeposit = field('minDeposit', raw.minDeposit, 0, 1000)
  const qualifyingStake = field('qualifyingStake', raw.qualifyingStake, 0.01, 1000)
  const noDeposit = raw.depositRequired === false && (reward === 'spins' || reward === 'money')
  if (noDeposit) {
    if (raw.minDeposit || raw.qualifyingStake) return drop('said to need no deposit, but a deposit or stake is given')
    minDeposit = 0
  }
  // A new customer has no balance, so the stake that unlocks the reward has to be deposited first.
  if (minDeposit === undefined && raw.newCustomersOnly) minDeposit = qualifyingStake
  if (minDeposit === undefined) return drop('minimum deposit not stated')

  // A stated multiplier always wins over a 'none' base; no wagering at all
  // needs the page's own sentence saying so, as a wrong 'none' turns a wagered bonus into cash.
  // Spins have no wagering on the deposit: a multiplier on it is the stake that unlocks them.
  const pageText = squash(sourceText)
  const on = BASES.find((b) => b === raw.wageringOn)
  const unlocksSpins = on === 'deposit' && reward === 'spins' && !noDeposit
  const stated = raw.wageringMultiplier === 0 ? undefined : field('wageringMultiplier', raw.wageringMultiplier, 1, 200)
  if (raw.wageringMultiplier && stated === undefined && !(unlocksSpins && qualifyingStake !== undefined)) return drop('wagering multiplier not found in the text')
  const multiplier = unlocksSpins ? undefined : stated
  const unlockStake = qualifyingStake ?? (unlocksSpins && stated !== undefined ? stated * minDeposit : undefined)
  let wagering: Offer['wagering']
  if (multiplier !== undefined) {
    // A no-deposit offer has no deposit to wager, so a multiplier on it would score as no wagering at all.
    if (!on || on === 'none' || (on === 'deposit' && noDeposit)) return drop('wagering base not stated')
    wagering = { multiplier, on }
  } else {
    // Case is ignored: a quote that starts mid-sentence is often given a new capital or loses one.
    const quote = squash(raw.noWageringQuote ?? '').toLowerCase()
    if (!quote || !pageText.toLowerCase().includes(quote)) return drop('wagering not stated')
    wagering = { multiplier: 0, on: 'none' }
  }

  const matchPercent = field('matchPercent', raw.matchPercent, 1, 1000)
  const maxBonus = field('maxBonus', raw.maxBonus, 0, 10000)
  // The page may print only the parts of a total, so each part is checked against it and multiplied here.
  // A total equal to its first part is that part (one day's spins, the coin size), not a second figure.
  const total = (name: string, v: number | null, a: number | undefined, b: number | undefined, min: number, max: number) => {
    if (a === undefined || b === undefined) return field(name, v, min, max)
    const product = Math.round(a * b * 10000) / 10000
    if (product >= min && product <= max && (v === null || v === a || v === product)) return product
    warn(`${name} ${String(v)} does not match ${a} x ${b}; ignored.`)
    return undefined
  }
  const perDay = field('freeSpinsPerDay', raw.freeSpinsPerDay, 1, 2000)
  const days = field('freeSpinsDays', raw.freeSpinsDays, 1, 365)
  const count = total('freeSpinsCount', raw.freeSpinsCount, perDay, days, 1, 2000)
  const coinSize = field('freeSpinsCoinSize', raw.freeSpinsCoinSize, 0.01, 10)
  const lines = field('freeSpinsLines', raw.freeSpinsLines, 1, 1000)
  const value = total('freeSpinsValue', raw.freeSpinsValue, coinSize, lines, 0.01, 10)
  const freeSpins =
    count !== undefined && value !== undefined
      ? { count, valuePerSpin: value, ...(raw.freeSpinsGame?.trim() ? { game: raw.freeSpinsGame.trim().slice(0, 80) } : {}) }
      : undefined
  if (count !== undefined && value === undefined) warn('Spin value not stated; spins left out of the offer.')
  const cbPercent = field('cashbackPercent', raw.cashbackPercent, 0.1, 100)
  const cbMax = field('cashbackMax', raw.cashbackMax, 0, 10000)
  const cashback = cbPercent !== undefined ? { percent: cbPercent, ...(cbMax !== undefined ? { max: cbMax } : {}) } : undefined

  if (reward === 'match' && matchPercent === undefined) return drop('match percent not stated')
  if (reward === 'spins' && !freeSpins) return drop('spin count or value not stated')
  if (reward === 'cashback' && !cashback) return drop('cashback percent not stated')
  if (reward === 'money' && maxBonus === undefined) return drop('reward not stated')
  const kind = offerKind(reward, noDeposit, wagering.multiplier === 0)
  if (!kind) return drop('a fixed bonus for a deposit is not scored')

  if (unlockStake) {
    warnings.push(`The reward needs £${unlockStake} staked first; the EV leaves out the expected loss on that stake.`)
  }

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

function offerKind(reward: (typeof REWARDS)[number], noDeposit: boolean, noWagering: boolean): OfferKind | undefined {
  if (noDeposit) return 'no_deposit'
  if (reward === 'spins') return noWagering ? 'no_wager_spins' : 'free_spins'
  if (reward === 'match') return 'deposit_match'
  return reward === 'cashback' ? 'cashback' : undefined
}

/** Whitespace collapsed to single spaces, so a quote matches across the page's line breaks. */
function squash(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function optional<K extends string, V>(key: K, v: V | undefined): Partial<Record<K, V>> {
  return v === undefined ? {} : ({ [key]: v } as Record<K, V>)
}
