import type { EvOptions, EvResult, Offer, Slot, Volatility } from './types'

const SPINS_PER_MINUTE = 6
/** GB online slot stake limit per spin for adults aged 25 and over */
const UK_SLOT_STAKE_LIMIT = 5
/** smallest stake most UK slots accept; a balance below it cannot be played */
const MIN_STAKE = 0.1
const STAKE_GRID = [0.1, 0.2, 0.5, 1, 2, 5]
/** stakes so small that wagering takes more spins than this (about 14 hours at 6 a minute) are not offered as plans */
const MAX_PLAN_SPINS = 5000
/** most spins one session can take (about 83 hours at 6 a minute): wagering needing more at every allowed stake is unplayable,
 * and target play with no wagering left stops here, keeping what it holds */
const MAX_SPINS_PER_RUN = 30000
/** spins allowed in the final run when sims is not given, so 100 offers score in a few seconds */
const SPIN_BUDGET = 1_000_000
/** search runs stop at whichever comes first: this many sims, or the spin cap once MIN_COARSE_SIMS are done */
const COARSE_SIMS = 2000
const MIN_COARSE_SIMS = 40
const COARSE_SPIN_CAP = 50_000
const DEFAULT_SIMS = 4000
/** a person can realistically spend about 3 hours a day on wagering */
const PLAY_MINUTES_PER_DAY = 180
const NON_STICKY_TARGETS = [2, 3, 5, Infinity]
/** sticky bonus with no wagering: withdraw once the amount above the bonus reaches this many deposits */
const STICKY_FREE_TARGETS = [2, 3, 5]
const CASHBACK_TARGETS = [1.5, 2, 3, 5]
/** cashback without a cap is scored at this deposit */
const UNCAPPED_CASHBACK_DEPOSIT = 100

/** stands in for a game missing from the slot table */
const GENERIC_SLOT: Slot = {
  id: 'generic',
  name: 'an eligible slot',
  provider: '',
  rtp: 0.96,
  volatility: 'medium',
  sdPerSpin: 7,
  source: '',
}

// Per-spin payout distribution, as multiples of stake. Most spins pay nothing, hits are
// split into small wins (two points at 0.4a and 1.6a with mean a) and a rare big-win tail
// (three points at v, 5v and 25v). The small wins carry a set share of the RTP per
// volatility class, the tail carries the rest, and the tail scale v and its probability
// are solved so the mean equals rtp and the standard deviation equals sdPerSpin.
interface Payout {
  rtp: number
  cdf: Float64Array
  x: Float64Array
}

/** typical share of paying spins per class, used when the provider publishes no hit frequency */
const HIT_RATE: Record<Volatility, number> = { low: 0.4, medium: 0.3, high: 0.25, very_high: 0.2 }
/** share of RTP paid by small wins: lower volatility games return most of their RTP in small hits */
const SMALL_WIN_SHARE: Record<Volatility, number> = { low: 0.75, medium: 0.65, high: 0.5, very_high: 0.4 }
const SMALL_POINTS = [0.4, 1.6]
const TAIL_POINTS = [1, 5, 25]
const TAIL_WEIGHTS = [0.8, 0.17, 0.03]

const payoutCache = new WeakMap<Slot, Payout>()

function payoutFor(slot: Slot): Payout {
  const cached = payoutCache.get(slot)
  if (cached) return cached
  const r = slot.rtp
  const hit = slot.hitFrequency ?? HIT_RATE[slot.volatility]
  const share = SMALL_WIN_SHARE[slot.volatility]
  const secondMoment = slot.sdPerSpin ** 2 + r ** 2
  const smallM2 = SMALL_POINTS.reduce((s, p) => s + p * p, 0) / SMALL_POINTS.length
  const tailM1 = TAIL_POINTS.reduce((s, t, i) => s + t * TAIL_WEIGHTS[i], 0)
  const tailM2 = TAIL_POINTS.reduce((s, t, i) => s + t * t * TAIL_WEIGHTS[i], 0)
  const tailMean = (1 - share) * r
  let q = 0
  let a = 0
  let v = 0
  // the small-win mass is hit - q, so solve by fixed point; q is tiny and settles in a few steps
  for (let i = 0; i < 5; i++) {
    const ps = hit - q
    a = (share * r) / ps
    const m2 = Math.max(secondMoment - ps * a * a * smallM2, tailMean * tailMean)
    v = (m2 / tailMean) * (tailM1 / tailM2)
    q = tailMean / (v * tailM1)
  }
  const ps = hit - q
  const x = [0, ...SMALL_POINTS.map((p) => p * a), ...TAIL_POINTS.map((t) => t * v)]
  const probs = [1 - hit, ...SMALL_POINTS.map(() => ps / SMALL_POINTS.length), ...TAIL_WEIGHTS.map((w) => w * q)]
  const cdf = new Float64Array(x.length)
  let acc = 0
  probs.forEach((p, i) => {
    acc += p
    cdf[i] = acc
  })
  cdf[cdf.length - 1] = 2
  const payout = { rtp: r, cdf, x: Float64Array.from(x) }
  payoutCache.set(slot, payout)
  return payout
}

function spin(p: Payout, u: number): number {
  let i = 0
  while (u >= p.cdf[i]) i++
  return p.x[i]
}

/** mulberry32: small, fast, deterministic for a seed, and needs no platform APIs */
function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Run {
  balance: number
  /** wagering still to do, in stake */
  left: number
  spins: number
  staked: number
  /** sum of stake * (payout - rtp): zero mean, used as a control variate */
  noise: number
}

/** spin until wagering is done, the balance reaches target, or it can no longer cover a spin; play with no wagering
 * left also stops at MAX_SPINS_PER_RUN, while finite wagering always ends because every bet is at least min(stake, MIN_STAKE) */
function play(run: Run, stake: number, target: number, p: Payout, rng: () => number): void {
  let bal = run.balance
  let left = run.left
  const maxSpins = Number.isFinite(left) ? Infinity : MAX_SPINS_PER_RUN
  let spins = 0
  let staked = 0
  let noise = 0
  while (left > 0 && bal >= MIN_STAKE && bal < target && spins < maxSpins) {
    const bet = bal < stake ? bal : stake
    const x = spin(p, rng())
    bal += bet * (x - 1)
    noise += bet * (x - p.rtp)
    left -= bet
    staked += bet
    spins++
  }
  run.balance = bal
  run.left = left
  run.spins += spins
  run.staked += staked
  run.noise += noise
}

interface Outcome {
  profit: number
  bust: boolean
  spins: number
  staked: number
  noise: number
}

interface Plan {
  deposit: number
  slot: Slot
  stake: number
  /** non_sticky and cashback: withdraw once the cash balance reaches this; sticky with no wagering: once the amount above the bonus does */
  target: number
}

type Sim = (rng: () => number, out: Outcome) => void

function norm(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function findSlot(name: string, slots: Slot[]): Slot | undefined {
  const n = norm(name)
  return slots.find((s) => norm(s.name) === n)
}

function eligibleSlots(offer: Offer, slots: Slot[]): Slot[] {
  const allowed = offer.eligibleGames?.length ? new Set(offer.eligibleGames.map(norm)) : null
  const excluded = new Set((offer.excludedGames ?? []).map(norm))
  return slots.filter((s) => (!allowed || allowed.has(norm(s.name))) && !excluded.has(norm(s.name)))
}

function bonusFor(offer: Offer, deposit: number): number {
  if (offer.kind === 'deposit_match') {
    return Math.min((deposit * (offer.matchPercent ?? 0)) / 100, offer.maxBonus ?? Infinity)
  }
  if (offer.kind === 'no_deposit' && !offer.freeSpins) return offer.maxBonus ?? 0
  return 0
}

/** stake needed to clear wagering: the requirement divided by the slot weighting */
function turnoverFor(offer: Offer, deposit: number, bonus: number): number {
  const { multiplier, on } = offer.wagering
  if (on === 'none' || multiplier <= 0) return 0
  if (offer.slotWeightingPct <= 0) return Infinity
  const base = on === 'deposit_plus_bonus' ? deposit + bonus : on === 'deposit' ? deposit : bonus
  return (multiplier * base * 100) / offer.slotWeightingPct
}

/** the deposit itself has to be wagered, so it is played with the reward instead of staying withdrawable */
function wagersDeposit(offer: Offer): boolean {
  return offer.wagering.on === 'deposit' || offer.wagering.on === 'deposit_plus_bonus'
}

function isSpinsOffer(offer: Offer): boolean {
  return offer.kind === 'free_spins' || offer.kind === 'no_wager_spins' || (offer.kind === 'no_deposit' && !!offer.freeSpins)
}

function spinsGame(offer: Offer, slots: Slot[]): Slot {
  const game = offer.freeSpins?.game
  return (game && findSlot(game, slots)) || GENERIC_SLOT
}

function buildSim(offer: Offer, plan: Plan, spinSlot: Slot): Sim {
  const cap = offer.maxCashout ?? Infinity
  const p = payoutFor(plan.slot)
  const { deposit: D, stake, target } = plan
  const run: Run = { balance: 0, left: 0, spins: 0, staked: 0, noise: 0 }
  const reset = (balance: number, left: number) => {
    run.balance = balance
    run.left = left
    run.spins = 0
    run.staked = 0
    run.noise = 0
  }
  const finish = (out: Outcome, profit: number, bust: boolean) => {
    out.profit = profit
    out.bust = bust
    out.spins = run.spins
    out.staked = run.staked
    out.noise = run.noise
  }

  if (isSpinsOffer(offer)) {
    const fs = offer.freeSpins!
    const sp = payoutFor(spinSlot)
    const noWager = offer.kind === 'no_wager_spins'
    return (rng, out) => {
      let won = 0
      for (let i = 0; i < fs.count; i++) won += fs.valuePerSpin * spin(sp, rng())
      const T = noWager ? 0 : turnoverFor(offer, D, won)
      const locksDeposit = wagersDeposit(offer)
      reset(T === 0 ? 0 : locksDeposit ? D + won : won, T)
      run.spins = fs.count
      run.noise = won - fs.count * fs.valuePerSpin * sp.rtp
      if (T === 0) return finish(out, Math.min(won, cap), false)
      play(run, stake, Infinity, p, rng)
      const done = run.left <= 0
      if (locksDeposit) return finish(out, done ? Math.min(run.balance, D + cap) - D : -D, !done)
      finish(out, done ? Math.min(run.balance, cap) : 0, !done)
    }
  }

  if (offer.kind === 'cashback') {
    const pct = (offer.cashback?.percent ?? 0) / 100
    const cbMax = offer.cashback?.max ?? Infinity
    return (rng, out) => {
      reset(D, Infinity)
      play(run, stake, target, p, rng)
      const net = run.balance - D
      const bust = run.balance < MIN_STAKE
      if (net >= 0) return finish(out, net, false)
      const cb = Math.min(-net * pct, cbMax)
      const T = turnoverFor(offer, D, cb)
      if (T === 0) return finish(out, net + Math.min(cb, cap), bust)
      run.balance = cb
      run.left = T
      play(run, stake, Infinity, p, rng)
      finish(out, net + (run.left <= 0 ? Math.min(run.balance, cap) : 0), bust)
    }
  }

  const B = bonusFor(offer, D)
  const T = turnoverFor(offer, D, B)

  if (offer.kind === 'no_deposit') {
    return (rng, out) => {
      reset(B, T)
      play(run, stake, Infinity, p, rng)
      const done = run.left <= 0
      finish(out, done ? Math.min(run.balance, cap) : 0, !done)
    }
  }

  if (offer.bonusType === 'non_sticky') {
    // cash play does not count toward wagering: the countdown starts when the cash runs out and the bonus activates
    return (rng, out) => {
      reset(D, Infinity)
      play(run, stake, target, p, rng)
      if (run.balance >= MIN_STAKE) return finish(out, run.balance - D, false)
      run.balance = B
      run.left = T
      play(run, stake, Infinity, p, rng)
      const done = run.left <= 0
      finish(out, done ? Math.min(run.balance, cap) - D : -D, !done)
    }
  }

  // the cap limits winnings: the deposit is the player's, so up to D + cap can be withdrawn
  const sticky = offer.bonusType === 'sticky'
  if (sticky && T === 0) {
    // no wagering, but the bonus is removed at withdrawal: play it until the amount above it reaches the target
    return (rng, out) => {
      reset(D + B, Infinity)
      play(run, stake, target + B, p, rng)
      if (run.balance - B < MIN_STAKE) return finish(out, -D, true)
      finish(out, Math.min(run.balance - B, D + cap) - D, false)
    }
  }
  return (rng, out) => {
    reset(D + B, T)
    play(run, stake, Infinity, p, rng)
    if (run.left > 0) return finish(out, -D, true)
    const withdraw = Math.min(sticky ? Math.max(run.balance - B, 0) : run.balance, D + cap)
    finish(out, withdraw - D, false)
  }
}

interface Stats {
  /** mean profit, corrected with the zero-mean spin noise as a control variate */
  mean: number
  profits: Float64Array
  bustRate: number
  meanSpins: number
  meanStaked: number
}

// Payout noise (stake times payout minus rtp, summed over spins) has a known mean of zero and
// drives most of the spread in profit, so regressing it out cuts the sims needed for a stable
// mean several times over: https://en.wikipedia.org/wiki/Control_variates
function simulate(sim: Sim, maxSims: number, seed: number, spinCap = Infinity): Stats {
  const rng = prng(seed)
  const out: Outcome = { profit: 0, bust: false, spins: 0, staked: 0, noise: 0 }
  const profits = new Float64Array(maxSims)
  const noises = new Float64Array(maxSims)
  let busts = 0
  let spins = 0
  let staked = 0
  let n = 0
  for (; n < maxSims && (n < MIN_COARSE_SIMS || spins < spinCap); n++) {
    sim(rng, out)
    profits[n] = out.profit
    noises[n] = out.noise
    if (out.bust) busts++
    spins += out.spins
    staked += out.staked
  }
  let mp = 0
  let mn = 0
  for (let i = 0; i < n; i++) {
    mp += profits[i]
    mn += noises[i]
  }
  mp /= n
  mn /= n
  let cov = 0
  let varN = 0
  for (let i = 0; i < n; i++) {
    cov += (profits[i] - mp) * (noises[i] - mn)
    varN += (noises[i] - mn) ** 2
  }
  const beta = varN > 0 ? cov / varN : 0
  return {
    mean: mp - beta * mn,
    profits: profits.subarray(0, n),
    bustRate: busts / n,
    meanSpins: spins / n,
    meanStaked: staked / n,
  }
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}

function gbp(x: number): string {
  const r = round2(x)
  const whole = Number.isInteger(r)
  return '£' + r.toLocaleString('en-GB', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })
}

function depositRange(offer: Offer): [number, number] {
  const lo = offer.minDeposit
  if (offer.kind === 'no_deposit') return [0, 0]
  if (offer.kind === 'deposit_match' && offer.matchPercent && offer.maxBonus !== undefined) {
    return [lo, Math.max(lo, (offer.maxBonus * 100) / offer.matchPercent)]
  }
  if (offer.kind === 'cashback' && offer.cashback?.percent) {
    const max = offer.cashback.max
    return [lo, Math.max(lo, max === undefined ? UNCAPPED_CASHBACK_DEPOSIT : (max * 100) / offer.cashback.percent)]
  }
  return [lo, lo]
}

/** allowed stakes, ascending, whose wagering fits in one session; empty when even the largest needs more than MAX_SPINS_PER_RUN */
function stakeGrid(offer: Offer, turnover: number): number[] {
  const limit = stakeLimit(offer)
  const grid = STAKE_GRID.filter((s) => s <= limit)
  if (limit < UK_SLOT_STAKE_LIMIT && !grid.includes(limit)) grid.push(limit)
  const feasible = grid.filter((s) => turnover / s <= MAX_SPINS_PER_RUN)
  const plans = feasible.filter((s) => turnover / s <= MAX_PLAN_SPINS)
  return plans.length ? plans : feasible.slice(-1)
}

function stakeLimit(offer: Offer): number {
  return Math.min(offer.maxBet ?? Infinity, UK_SLOT_STAKE_LIMIT)
}

/** the highest-RTP games plus the best game of each volatility class, so the search sees the whole variance range */
function candidateSlots(eligible: Slot[]): Slot[] {
  const byRtp = [...eligible].sort((a, b) => b.rtp - a.rtp)
  const picked = new Set(byRtp.slice(0, 3))
  const classes: Volatility[] = ['low', 'medium', 'high', 'very_high']
  for (const v of classes) {
    const best = byRtp.find((s) => s.volatility === v)
    if (best) picked.add(best)
  }
  return [...picked]
}

function percentile(sorted: Float64Array, q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
}

function emptyResult(offer: Offer, deposit: number, notes: string[], stopRules: string[]): EvResult {
  return {
    offerId: offer.id,
    ev: 0,
    evPerPoundDeposited: 0,
    pProfit: 0,
    pBust: 0,
    p10: 0,
    p50: 0,
    p90: 0,
    turnover: 0,
    minutes: 0,
    recommended: { deposit, slot: null, stake: 0, stopRules },
    method: 'closed_form',
    notes,
  }
}

function stopRules(offer: Offer, plan: Plan, slotName: string, turnover: number, spinSlot: Slot): string[] {
  const cap = offer.maxCashout
  const capText = cap !== undefined ? ` (withdrawals capped at ${gbp(cap)})` : ''
  const how = `${slotName} at ${gbp(plan.stake)} a spin`
  const rules: string[] = []
  const D = plan.deposit
  const B = bonusFor(offer, D)
  const wager = Number.isFinite(turnover) && turnover > 0 ? `until ${gbp(turnover)} of wagering is done` : ''

  if (isSpinsOffer(offer)) {
    const fs = offer.freeSpins!
    if (offer.kind !== 'no_deposit') rules.push(`Deposit ${gbp(D)} to unlock the spins.`)
    rules.push(`Play the ${fs.count} spins at ${gbp(fs.valuePerSpin)} on ${spinSlot === GENERIC_SLOT ? fs.game ?? 'the game they are credited on' : spinSlot.name}.`)
    if (turnoverFor(offer, D, 1) > 0 && offer.kind !== 'no_wager_spins') {
      const funds = wagersDeposit(offer) ? 'deposit and winnings' : 'winnings'
      const base = offer.wagering.on === 'deposit' ? 'deposit' : funds
      rules.push(`Play the ${funds} on ${how} until ${offer.wagering.multiplier}x the ${base} is wagered, then withdraw${capText}.`)
      rules.push('Stop if the balance hits zero.')
    } else {
      rules.push(`Withdraw the winnings${capText}.`)
    }
    return rules
  }

  if (offer.kind === 'cashback') {
    rules.push(`Deposit ${gbp(D)} and play ${how}.`)
    rules.push(`If the balance reaches ${gbp(plan.target)}, withdraw and stop.`)
    rules.push(`If the balance hits zero, stop and claim the ${offer.cashback?.percent ?? 0}% cashback.`)
    return rules
  }

  if (offer.kind === 'no_deposit') {
    rules.push(`Claim the ${gbp(B)} bonus, then play ${how} ${wager}, then withdraw${capText}.`)
    rules.push('Stop if the balance hits zero.')
    return rules
  }

  rules.push(`Deposit ${gbp(D)} and claim the ${gbp(B)} bonus.`)
  if (offer.bonusType === 'non_sticky') {
    rules.push(`Play ${how} with your cash first.`)
    if (Number.isFinite(plan.target)) {
      rules.push(`If cash balance reaches ${gbp(plan.target)} before the bonus activates, withdraw and stop (this forfeits the bonus).`)
    }
    rules.push(`If the cash runs out, keep playing with the bonus ${wager}, then withdraw${capText}.`)
  } else if (offer.bonusType === 'sticky' && !wager) {
    rules.push(`Play ${how} until the balance reaches ${gbp(plan.target + B)}, then withdraw everything above the ${gbp(B)} bonus, which is removed at withdrawal${capText}.`)
  } else if (offer.bonusType === 'sticky') {
    rules.push(`Play ${how} ${wager}, then withdraw everything above the ${gbp(B)} bonus, which is removed at withdrawal${capText}.`)
  } else {
    rules.push(`Play ${how} ${wager}, then withdraw${capText}.`)
  }
  rules.push('Stop if balance hits zero.')
  if (offer.maxBet !== undefined) rules.push(`Never stake more than ${gbp(offer.maxBet)} a spin while the bonus is active.`)
  return rules
}

export function evaluateOffer(offer: Offer, opts: EvOptions): EvResult {
  const seed = opts.seed ?? 1
  const notes: string[] = []
  const eligible = eligibleSlots(offer, opts.slots)
  const playSlots = eligible.length ? candidateSlots(eligible) : [GENERIC_SLOT]
  if (!eligible.length) {
    notes.push(
      offer.eligibleGames?.length
        ? `None of the eligible games (${offer.eligibleGames.join(', ')}) are in the slot table: scored as a 96% RTP medium-volatility slot.`
        : 'No slot in the table is allowed: scored as a 96% RTP medium-volatility slot.',
    )
  }
  const spinSlot = spinsGame(offer, opts.slots)
  if (isSpinsOffer(offer) && spinSlot === GENERIC_SLOT) {
    notes.push(
      offer.freeSpins?.game
        ? `Spins game ${offer.freeSpins.game} is not in the slot table: assumed 96% RTP.`
        : 'The offer does not name the spins game: scored as a 96% RTP medium-volatility slot, so check which game the spins are on.',
    )
  }
  if (isSpinsOffer(offer) && !offer.freeSpins?.count) {
    return emptyResult(offer, offer.minDeposit, ['The spin count or value is missing, so the offer cannot be scored.'], [])
  }

  const [lo, hi] = depositRange(offer)
  const startDeposit = opts.deposit ?? hi
  const deposits = opts.deposit !== undefined ? [opts.deposit] : [...new Set([lo, round2((lo + hi) / 2), hi])]
  if (offer.kind === 'cashback' && offer.cashback?.max === undefined && opts.deposit === undefined) {
    notes.push(`Cashback has no cap: scored at deposits up to ${gbp(hi)}.`)
  }
  if (isSpinsOffer(offer) && offer.kind !== 'no_deposit' && !wagersDeposit(offer)) {
    notes.push('Assumes the qualifying deposit stays withdrawable; terms that require it to be staked first cost about 4% of it on a 96% slot.')
  }

  const bonus = bonusFor(offer, startDeposit)
  const turnover = isSpinsOffer(offer)
    ? turnoverFor(offer, startDeposit, (offer.freeSpins!.count * offer.freeSpins!.valuePerSpin * spinSlot.rtp))
    : turnoverFor(offer, startDeposit, bonus)

  if (turnover === Infinity) {
    return emptyResult(offer, startDeposit, [...notes, 'Slots contribute 0% to wagering, so the bonus cannot be cleared on slots: skip it.'], [
      'Skip this offer: slot play does not count toward its wagering.',
    ])
  }

  // closed form: a bonus with no wagering is worth its face value
  if (offer.kind === 'deposit_match' && offer.bonusType !== 'sticky' && turnover === 0) {
    const ev = Math.min(bonus, offer.maxCashout ?? Infinity)
    return {
      ...emptyResult(offer, startDeposit, notes, [`Deposit ${gbp(startDeposit)}, claim the ${gbp(bonus)} bonus and withdraw it: it has no wagering.`]),
      ev,
      evPerPoundDeposited: startDeposit > 0 ? ev / startDeposit : 0,
      pProfit: ev > 0 ? 1 : 0,
      p10: ev,
      p50: ev,
      p90: ev,
    }
  }
  if (offer.kind === 'no_deposit' && !offer.freeSpins && turnover === 0) {
    const ev = Math.min(bonus, offer.maxCashout ?? Infinity)
    return {
      ...emptyResult(offer, 0, notes, [`Claim the ${gbp(bonus)} bonus and withdraw it: it has no wagering.`]),
      ev,
      pProfit: ev > 0 ? 1 : 0,
      p10: ev,
      p50: ev,
      p90: ev,
    }
  }

  const targetsFor = (deposit: number): number[] =>
    offer.kind === 'cashback'
      ? CASHBACK_TARGETS.map((t) => t * deposit)
      : offer.kind !== 'deposit_match'
        ? [Infinity]
        : offer.bonusType === 'non_sticky'
          ? NON_STICKY_TARGETS.map((t) => t * deposit)
          : offer.bonusType === 'sticky' && turnover === 0
            ? STICKY_FREE_TARGETS.map((t) => t * deposit)
            : [Infinity]

  const stakes = stakeGrid(offer, turnover)
  if (!stakes.length) {
    const limit = stakeLimit(offer)
    const hours = Math.ceil(turnover / limit / SPINS_PER_MINUTE / 60)
    return emptyResult(
      offer,
      startDeposit,
      [...notes, `Wagering of ${gbp(turnover)} needs over ${MAX_SPINS_PER_RUN.toLocaleString('en-GB')} spins even at the ${gbp(limit)} max stake (about ${hours} hours of play): not realistically playable.`],
      ['Skip this offer: its wagering cannot realistically be finished.'],
    )
  }
  const maxStake = stakes[stakes.length - 1]
  const simFor = (p: Plan) => buildSim(offer, p, spinSlot)

  // coordinate search with few sims and common random numbers: slot, then stake, then target, then deposit
  const initialTargets = targetsFor(startDeposit)
  let plan: Plan = { deposit: startDeposit, slot: playSlots[0], stake: maxStake, target: initialTargets[initialTargets.length - 1] }
  let pilot: Stats | null = null
  const pick = (candidates: Plan[]): void => {
    for (const c of candidates) {
      const stats = simulate(simFor(c), COARSE_SIMS, seed, COARSE_SPIN_CAP)
      if (!pilot || stats.mean > pilot.mean) {
        pilot = stats
        plan = c
      }
    }
  }
  const spinsOnly = isSpinsOffer(offer) && (offer.kind === 'no_wager_spins' || turnover === 0)
  if (spinsOnly) {
    plan = { ...plan, slot: spinSlot, stake: offer.freeSpins!.valuePerSpin }
  } else {
    pick(playSlots.map((slot) => ({ ...plan, slot })))
    if (stakes.length > 1) pick(stakes.map((stake) => ({ ...plan, stake })))
    if (initialTargets.length > 1) pick(initialTargets.map((target) => ({ ...plan, target })))
  }
  if (deposits.length > 1) {
    const ratio = Number.isFinite(plan.target) ? plan.target / plan.deposit : Infinity
    pick(deposits.map((deposit) => ({ ...plan, deposit, target: ratio * deposit })))
  }

  pilot ??= simulate(simFor(plan), COARSE_SIMS, seed, COARSE_SPIN_CAP)
  let sims = opts.sims ?? DEFAULT_SIMS
  if (opts.sims === undefined) {
    const affordable = Math.max(COARSE_SIMS * 4, Math.floor(SPIN_BUDGET / Math.max(1, pilot.meanSpins)))
    if (affordable < sims) {
      sims = affordable
      notes.push(`Long wagering: scored with ${sims} simulations instead of ${DEFAULT_SIMS}.`)
    }
  }
  // a fresh seed for the reported numbers, so the search's luckiest draw does not inflate them
  const stats = simulate(simFor(plan), sims, seed + 0x9e3779b9)
  const sorted = Float64Array.from(stats.profits).sort()
  let profitable = 0
  for (const p of stats.profits) if (p > 0.005) profitable++

  const finalBonus = bonusFor(offer, plan.deposit)
  const finalTurnover = isSpinsOffer(offer)
    ? turnover
    : offer.kind === 'cashback'
      ? stats.meanStaked
      : turnoverFor(offer, plan.deposit, finalBonus)
  const minutes = stats.meanSpins / SPINS_PER_MINUTE

  if (offer.expiryDays !== undefined && Number.isFinite(finalTurnover) && finalTurnover > 0) {
    const fullMinutes = finalTurnover / plan.stake / SPINS_PER_MINUTE
    const hours = Math.ceil(fullMinutes / 60)
    if (fullMinutes > offer.expiryDays * 24 * 60) {
      notes.push(`Full wagering needs about ${hours} hours of play, longer than the ${offer.expiryDays}-day expiry.`)
    } else if (fullMinutes > offer.expiryDays * PLAY_MINUTES_PER_DAY) {
      notes.push(`Expiry is tight: full wagering needs about ${hours} hours of play within ${offer.expiryDays} days.`)
    }
  }
  if (offer.maxBet === undefined && !isSpinsOffer(offer)) {
    notes.push(`No max bet in the terms: stakes are capped at the ${gbp(UK_SLOT_STAKE_LIMIT)} UK slot limit.`)
  }
  const recSlot = plan.slot === GENERIC_SLOT ? null : plan.slot
  const rtpSlots = new Set([recSlot, isSpinsOffer(offer) ? spinSlot : null])
  for (const s of rtpSlots) {
    if (s && s !== GENERIC_SLOT) notes.push(`RTP assumes the provider's top version of ${s.name} (${(s.rtp * 100).toFixed(2)}%): check the game's info screen.`)
  }

  const closedForm = offer.kind === 'no_wager_spins' && offer.maxCashout === undefined
  const fs = offer.freeSpins
  const ev = closedForm && fs ? fs.count * fs.valuePerSpin * spinSlot.rtp : stats.mean
  const slotName = recSlot?.name ?? (offer.eligibleGames?.length ? `one of ${offer.eligibleGames.join(', ')}` : GENERIC_SLOT.name)

  return {
    offerId: offer.id,
    ev: round2(ev),
    evPerPoundDeposited: plan.deposit > 0 ? ev / plan.deposit : 0,
    pProfit: profitable / stats.profits.length,
    pBust: stats.bustRate,
    p10: round2(percentile(sorted, 0.1)),
    p50: round2(percentile(sorted, 0.5)),
    p90: round2(percentile(sorted, 0.9)),
    turnover: round2(finalTurnover),
    minutes: Math.round(minutes),
    recommended: {
      deposit: plan.deposit,
      slot: recSlot,
      stake: plan.stake,
      stopRules: stopRules(offer, plan, slotName, finalTurnover, spinSlot),
    },
    method: closedForm ? 'closed_form' : 'monte_carlo',
    notes,
  }
}
