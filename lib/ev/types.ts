// Shared contract for the EV scanner: the scanner Worker writes Offers, the engine
// scores them, the /ev page and its API read both. All money is GBP.

export type OfferKind =
  | 'deposit_match' // % match on a deposit, paid as bonus funds
  | 'free_spins' // spins credited after a qualifying deposit
  | 'no_deposit' // bonus or spins with no deposit needed
  | 'cashback' // a share of net losses returned
  | 'no_wager_spins' // spins whose winnings are paid as cash

export type WageringBase = 'bonus' | 'deposit' | 'deposit_plus_bonus' | 'winnings' | 'none'

/** sticky: bonus is never withdrawable. non_sticky: cash is played first and can be withdrawn before the bonus is touched. cash: no restriction. */
export type BonusType = 'sticky' | 'non_sticky' | 'cash'

export type Volatility = 'low' | 'medium' | 'high' | 'very_high'

export interface Offer {
  /** stable id: slug of operator + kind + headline numbers */
  id: string
  operator: string
  operatorUrl: string
  /** UKGC account number when the page shows it */
  ukgcLicence?: string
  title: string
  sourceUrl: string
  termsUrl?: string
  kind: OfferKind
  newCustomersOnly: boolean
  minDeposit: number
  /** deposit_match: 100 means a 100% match */
  matchPercent?: number
  maxBonus?: number
  freeSpins?: { count: number; valuePerSpin: number; game?: string }
  /** cashback: percent of net losses and the cap */
  cashback?: { percent: number; max?: number }
  wagering: { multiplier: number; on: WageringBase }
  bonusType: BonusType
  maxBet?: number
  maxCashout?: number
  expiryDays?: number
  eligibleGames?: string[]
  excludedGames?: string[]
  /** products the offer's bonus or wagering spans; UKGC bans incentives across more than one */
  products: Array<'casino' | 'betting' | 'bingo' | 'lottery' | 'poker'>
  /** share of a slot stake that counts toward wagering, 0-100 */
  slotWeightingPct: number
  /** verbatim key terms the numbers were read from */
  rawTerms: string
  extractedAt: string
  /** 0-1: how sure extraction is that every number above is right */
  confidence: number
  /** extraction or compliance problems a human should check */
  warnings: string[]
}

export interface Slot {
  id: string
  name: string
  provider: string
  /** return to player, 0-1 (0.965 = 96.5%) */
  rtp: number
  volatility: Volatility
  /** standard deviation of one spin's return per unit stake */
  sdPerSpin: number
  maxWinX?: number
  /** share of spins that pay anything, 0-1, when the provider publishes it */
  hitFrequency?: number
  source: string
}

export interface EvOptions {
  slots: Slot[]
  /** deposit to evaluate; defaults to the one that maximises EV within the offer's limits */
  deposit?: number
  sims?: number
  seed?: number
}

export interface EvResult {
  offerId: string
  /** expected profit in GBP for the recommended deposit, after all terms */
  ev: number
  evPerPoundDeposited: number
  pProfit: number
  pBust: number
  /** profit percentiles in GBP */
  p10: number
  p50: number
  p90: number
  /** expected total stake needed to clear wagering */
  turnover: number
  /** expected minutes of play at 6 spins a minute */
  minutes: number
  recommended: {
    deposit: number
    slot: Slot | null
    stake: number
    /** plain instructions: when to stop, when to withdraw */
    stopRules: string[]
  }
  method: 'monte_carlo' | 'closed_form'
  notes: string[]
}

export const CLAIM_STATUSES = ['planned', 'playing', 'withdrawn', 'busted', 'voided'] as const
export type ClaimStatus = (typeof CLAIM_STATUSES)[number]

export interface Claim {
  id: string
  offerId: string | null
  operator: string
  claimedAt: string
  deposit: number
  bonus: number
  cashout: number | null
  status: ClaimStatus
  notes: string
  /** expected profit in GBP recorded when the claim was logged; null when unknown */
  expectedEv: number | null
}
