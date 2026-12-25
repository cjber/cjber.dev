import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateOffer } from '../lib/ev/engine'
import { complianceWarnings } from '../lib/ev/rules'
import { SLOTS } from '../lib/ev/slots'
import type { Offer, Slot } from '../lib/ev/types'

const base: Offer = {
  id: 'test',
  operator: 'Test Casino',
  operatorUrl: 'https://example.com',
  ukgcLicence: '00000',
  title: '100% up to £100',
  sourceUrl: 'https://example.com/promo',
  termsUrl: 'https://example.com/terms',
  kind: 'deposit_match',
  newCustomersOnly: true,
  minDeposit: 10,
  matchPercent: 100,
  maxBonus: 100,
  wagering: { multiplier: 10, on: 'bonus' },
  bonusType: 'sticky',
  maxBet: 5,
  expiryDays: 30,
  slotWeightingPct: 100,
  rawTerms: '100% match up to £100, 10x wagering on bonus, max bet £5.',
  extractedAt: '2026-12-18T00:00:00Z',
  confidence: 0.95,
  warnings: [],
  products: ['casino'],
}

const slot = (name: string): Slot => {
  const s = SLOTS.find((x) => x.name === name)
  assert.ok(s, name)
  return s
}

test('slot table has sourced RTPs', () => {
  assert.ok(SLOTS.length >= 25)
  assert.equal(new Set(SLOTS.map((s) => s.id)).size, SLOTS.length)
  for (const s of SLOTS) {
    assert.ok(s.rtp > 0.9 && s.rtp < 1, s.name)
    assert.ok(s.sdPerSpin > 0, s.name)
    assert.match(s.source, /^https:\/\//, s.name)
  }
})

test('no-wager spins are worth spins x value x rtp', () => {
  const offer: Offer = {
    ...base,
    kind: 'no_wager_spins',
    freeSpins: { count: 100, valuePerSpin: 0.1, game: 'Starburst' },
    wagering: { multiplier: 0, on: 'none' },
  }
  const r = evaluateOffer(offer, { slots: SLOTS, seed: 7 })
  assert.equal(r.method, 'closed_form')
  assert.ok(Math.abs(r.ev - 100 * 0.1 * slot('Starburst').rtp) < 0.01)
  // the simulated spread is centred on the same value
  assert.ok(r.p10 < r.ev && r.ev < r.p90)
})

test('wagered free spins are simulated near spins x value x rtp before wagering costs', () => {
  const offer: Offer = {
    ...base,
    kind: 'free_spins',
    freeSpins: { count: 200, valuePerSpin: 0.1, game: 'Blood Suckers' },
    wagering: { multiplier: 1, on: 'winnings' },
    eligibleGames: ['Blood Suckers'],
  }
  const r = evaluateOffer(offer, { slots: SLOTS, seed: 3 })
  assert.equal(r.method, 'monte_carlo')
  // 1x on winnings at 98% costs about 2% of them
  assert.ok(Math.abs(r.ev - 20 * 0.98 * 0.98) < 1, String(r.ev))
})

test('a 0x wagering cash bonus is worth the bonus', () => {
  for (const bonusType of ['cash', 'non_sticky'] as const) {
    const r = evaluateOffer({ ...base, bonusType, wagering: { multiplier: 0, on: 'none' } }, { slots: SLOTS })
    assert.equal(r.ev, 100)
    assert.equal(r.recommended.deposit, 100)
    assert.equal(r.pProfit, 1)
  }
})

test('heavy wagering at 96% RTP is negative', () => {
  const offer: Offer = { ...base, wagering: { multiplier: 35, on: 'deposit_plus_bonus' }, maxBet: 0.5, maxCashout: 200 }
  const r = evaluateOffer(offer, { slots: [slot('Starburst')], seed: 1 })
  assert.ok(r.ev < 0, String(r.ev))
})

test('non-sticky beats sticky on the same terms', () => {
  const opts = { slots: SLOTS, seed: 11 }
  const sticky = evaluateOffer(base, opts)
  const nonSticky = evaluateOffer({ ...base, bonusType: 'non_sticky' }, opts)
  assert.ok(sticky.ev > 0)
  assert.ok(nonSticky.ev > sticky.ev, `${nonSticky.ev} vs ${sticky.ev}`)
})

test('sticky max cashout caps winnings, not the deposit', () => {
  const r = evaluateOffer({ ...base, maxCashout: 100 }, { slots: SLOTS, deposit: 100, seed: 5 })
  // capping the whole withdrawal at £100 would make every outcome a loss or break-even
  assert.ok(r.pProfit > 0.2, String(r.pProfit))
  assert.ok(r.p90 > 50 && r.p90 <= 100, String(r.p90))
})

test('a sticky bonus with no wagering is played up to a target, not scored at zero', () => {
  const r = evaluateOffer({ ...base, wagering: { multiplier: 0, on: 'none' } }, { slots: SLOTS, deposit: 100, seed: 5 })
  assert.ok(r.ev > 10, String(r.ev))
  assert.ok(r.recommended.stopRules.some((s) => s.includes('until the balance reaches')))
})

test('non-sticky wagering starts when the bonus activates and max cashout applies to it', () => {
  const offer: Offer = { ...base, bonusType: 'non_sticky', wagering: { multiplier: 1, on: 'bonus' } }
  const r = evaluateOffer(offer, { slots: SLOTS, deposit: 100, seed: 9 })
  // the bonus is only played once the cash busts, so it is worth well under its face value
  assert.ok(r.ev > 0 && r.ev < 90, String(r.ev))
  const capped = evaluateOffer({ ...offer, maxCashout: 20 }, { slots: SLOTS, deposit: 100, seed: 9 })
  assert.ok(capped.ev < r.ev, `${capped.ev} vs ${r.ev}`)
})

test('wagering too long for one session at any stake is unplayable, not a bust', () => {
  const offer: Offer = { ...base, bonusType: 'cash', maxBonus: 500, wagering: { multiplier: 20, on: 'deposit_plus_bonus' }, maxBet: 0.5 }
  const r = evaluateOffer(offer, { slots: SLOTS, deposit: 500 })
  assert.equal(r.ev, 0)
  assert.equal(r.pBust, 0)
  assert.ok(r.notes.some((n) => n.includes('not realistically playable')), r.notes.join(' '))
  // a long but feasible plan finishes its wagering in every run
  const feasible = evaluateOffer({ ...offer, maxBonus: 100, wagering: { multiplier: 20, on: 'bonus' } }, { slots: SLOTS, deposit: 100, sims: 200 })
  assert.equal(feasible.recommended.stake, 0.5)
  assert.ok(feasible.pBust < 1)
})

test('unnamed spins game is scored as a generic slot with a note', () => {
  const offer: Offer = { ...base, kind: 'free_spins', freeSpins: { count: 20, valuePerSpin: 0.5 }, wagering: { multiplier: 5, on: 'winnings' } }
  const r = evaluateOffer(offer, { slots: SLOTS, seed: 2 })
  assert.ok(r.notes.some((n) => n.includes('does not name the spins game')))
  assert.ok(!r.notes.some((n) => n.includes('Blood Suckers')))
})

test('the deposit note only shows when the deposit stays withdrawable', () => {
  const spins: Offer = { ...base, kind: 'free_spins', freeSpins: { count: 50, valuePerSpin: 0.1, game: 'Starburst' }, wagering: { multiplier: 10, on: 'winnings' } }
  const note = (o: Offer) => evaluateOffer(o, { slots: SLOTS, seed: 4, sims: 200 }).notes.some((n) => n.includes('stays withdrawable'))
  assert.ok(note(spins))
  assert.ok(!note({ ...spins, wagering: { multiplier: 10, on: 'deposit_plus_bonus' } }))
  assert.ok(!note({ ...spins, wagering: { multiplier: 10, on: 'deposit' } }))
})

test('spins with wagering on the deposit put the deposit at risk', () => {
  const spins: Offer = { ...base, kind: 'free_spins', minDeposit: 10, freeSpins: { count: 1, valuePerSpin: 0.1 }, wagering: { multiplier: 35, on: 'deposit' } }
  const r = evaluateOffer(spins, { slots: SLOTS, seed: 4, sims: 500 })
  assert.equal(r.turnover, 350)
  assert.ok(r.ev < 0 && r.p10 === -10, JSON.stringify(r))
  assert.ok(r.recommended.stopRules.some((s) => s.includes('until 35x the deposit is wagered')))
})

test('max bet is respected', () => {
  const r = evaluateOffer({ ...base, maxBet: 0.3 }, { slots: SLOTS })
  assert.ok(r.recommended.stake <= 0.3)
  const uncapped = evaluateOffer({ ...base, maxBet: undefined }, { slots: SLOTS })
  assert.ok(uncapped.recommended.stake <= 5)
})

test('slot weighting scales turnover and excluded games are never picked', () => {
  const r = evaluateOffer({ ...base, slotWeightingPct: 50, excludedGames: ['jokerizer', 'DEAD OR ALIVE 2'] }, { slots: SLOTS })
  assert.equal(r.turnover, 2000)
  assert.ok(!['Jokerizer', 'Dead or Alive 2'].includes(r.recommended.slot?.name ?? ''))
  const eligible = evaluateOffer({ ...base, eligibleGames: ['starburst'] }, { slots: SLOTS })
  assert.equal(eligible.recommended.slot?.name, 'Starburst')
  const zero = evaluateOffer({ ...base, slotWeightingPct: 0 }, { slots: SLOTS })
  assert.equal(zero.ev, 0)
})

test('deposit given in options is used', () => {
  const r = evaluateOffer(base, { slots: SLOTS, deposit: 20 })
  assert.equal(r.recommended.deposit, 20)
})

test('results are deterministic for a seed', () => {
  const offer: Offer = { ...base, bonusType: 'non_sticky' }
  assert.deepEqual(evaluateOffer(offer, { slots: SLOTS, seed: 42 }), evaluateOffer(offer, { slots: SLOTS, seed: 42 }))
})

test('stop rules name the plan', () => {
  const r = evaluateOffer({ ...base, bonusType: 'non_sticky' }, { slots: SLOTS })
  const text = r.recommended.stopRules.join(' ')
  assert.ok(text.includes(r.recommended.slot!.name))
  assert.ok(text.includes('£1,000 of wagering'))
  assert.ok(r.recommended.stopRules.some((s) => s.toLowerCase().includes('zero')))
})

test('scores 100 offers within a few seconds', () => {
  const kinds: Offer[] = [
    base,
    { ...base, bonusType: 'non_sticky' },
    { ...base, matchPercent: 200, maxBonus: 50, maxBet: 2 },
    { ...base, kind: 'free_spins', freeSpins: { count: 50, valuePerSpin: 0.1, game: 'Big Bass Bonanza' }, wagering: { multiplier: 10, on: 'winnings' }, maxCashout: 100 },
    { ...base, kind: 'no_wager_spins', freeSpins: { count: 100, valuePerSpin: 0.1, game: 'Fishin\' Frenzy' }, wagering: { multiplier: 0, on: 'none' } },
    { ...base, kind: 'cashback', cashback: { percent: 10, max: 50 }, wagering: { multiplier: 0, on: 'none' } },
    { ...base, kind: 'no_deposit', minDeposit: 0, maxBonus: 10, maxCashout: 50 },
    { ...base, wagering: { multiplier: 10, on: 'deposit_plus_bonus' }, maxBet: 1 },
    { ...base, bonusType: 'non_sticky', matchPercent: 50, maxBonus: 200 },
    { ...base, kind: 'free_spins', freeSpins: { count: 20, valuePerSpin: 0.5 }, wagering: { multiplier: 5, on: 'winnings' } },
  ]
  const start = performance.now()
  for (let i = 0; i < 100; i++) evaluateOffer({ ...kinds[i % kinds.length], id: String(i) }, { slots: SLOTS, seed: i })
  const seconds = (performance.now() - start) / 1000
  assert.ok(seconds < 15, `${seconds.toFixed(1)}s`)
})

test('compliance flags wagering over the 10x cap', () => {
  assert.deepEqual(complianceWarnings(base), [])
  const over = complianceWarnings({ ...base, wagering: { multiplier: 35, on: 'bonus' } })
  assert.ok(over.some((w) => w.includes('10x cap')))
  // 10x on deposit plus a 100% bonus is 20x the bonus funds
  const dpb = complianceWarnings({ ...base, wagering: { multiplier: 10, on: 'deposit_plus_bonus' } })
  assert.ok(dpb.some((w) => w.includes('20x the bonus funds')))
})

test('deposit wagering turnover and compliance use the deposit alone', () => {
  const depositOnly = evaluateOffer({ ...base, wagering: { multiplier: 10, on: 'deposit' } }, { slots: SLOTS, deposit: 100, sims: 200 })
  assert.equal(depositOnly.turnover, 1000)
  const dpb = evaluateOffer({ ...base, wagering: { multiplier: 10, on: 'deposit_plus_bonus' } }, { slots: SLOTS, deposit: 100, sims: 200 })
  assert.equal(dpb.turnover, 2000)
  // 10x deposit against a 100% match is 10x the bonus, at the cap; a 50% match makes it 20x
  assert.deepEqual(complianceWarnings({ ...base, wagering: { multiplier: 10, on: 'deposit' } }), [])
  const over = complianceWarnings({ ...base, matchPercent: 50, wagering: { multiplier: 10, on: 'deposit' } })
  assert.ok(over.some((w) => w.includes('20x the bonus funds')))
  const noMatch = complianceWarnings({ ...base, matchPercent: undefined, wagering: { multiplier: 10, on: 'deposit' } })
  assert.ok(noMatch.some((w) => w.includes('deposit or deposit plus bonus') && w.includes('match percent')))
})

test('compliance flags mixed products, low confidence and missing terms', () => {
  const w = complianceWarnings({
    ...base,
    products: ['betting', 'casino'],
    confidence: 0.4,
    maxBet: undefined,
    termsUrl: undefined,
    ukgcLicence: undefined,
  })
  assert.ok(w.some((x) => x.includes('more than one product')))
  assert.ok(w.some((x) => x.includes('Low extraction confidence')))
  assert.ok(w.some((x) => x.includes('max bet') && x.includes('terms link')))
  assert.ok(w.some((x) => x.includes('UKGC account number')))
})
