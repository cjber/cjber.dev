import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mentioned, parseAiJson, toOffer, type RawOffer } from '../src/extract'
import { htmlToText, readCapped } from '../src/fetch-page'
import type { Source } from '../src/sources'

const source: Source = { name: 'Test Casino', url: 'https://www.test.example/promotions', mode: 'fetch', termsUrl: 'https://www.test.example/terms' }
const now = '2026-12-18T00:00:00.000Z'
const text =
  'New customers only. Deposit £10 and get a 100% bonus up to £50. 10x wagering on the bonus. Max bet £5. ' +
  'Bonus expires after 30 days. 50 Free Spins on Big Bass Bonanza worth 10p each. Slots contribute 100%. Licence 39326.\n' +
  'Spin winnings are paid in cash with no wagering requirements.'

function raw(over: Partial<RawOffer> = {}): RawOffer {
  return {
    title: '100% up to £50', excludedAs: null, forGreatBritain: true, depositRequired: true, reward: 'match', newCustomersOnly: true, minDeposit: 10, qualifyingStake: null, matchPercent: 100, maxBonus: 50,
    freeSpinsCount: null, freeSpinsPerDay: null, freeSpinsDays: null, freeSpinsValue: null, freeSpinsCoinSize: null, freeSpinsLines: null, freeSpinsGame: null, cashbackPercent: null, cashbackMax: null,
    wageringMultiplier: 10, wageringOn: 'bonus', noWageringQuote: null, bonusType: 'non_sticky', maxBet: 5, maxCashout: null, expiryDays: 30,
    eligibleGames: null, excludedGames: null, products: ['casino'], slotWeightingPct: 100, ukgcLicence: '39326',
    rawTerms: 'Deposit £10 and get a 100% bonus up to £50. 10x wagering on the bonus.', confidence: 0.9, ...over,
  }
}

test('htmlToText drops scripts, keeps blocks on lines and decodes entities', () => {
  const html = '<html><head><title>x</title></head><body><script>var a=1</script><p>Get &pound;50&nbsp;bonus</p><div>10x &amp; more</div></body></html>'
  assert.equal(htmlToText(html), 'Get £50 bonus\n10x & more')
})

test('mentioned matches whole numbers, pence and thousands but not digits inside other numbers', () => {
  assert.ok(mentioned('up to £1,000', 1000))
  assert.ok(mentioned('worth 10p each', 0.1))
  assert.ok(mentioned('£0.20 per spin', 0.2))
  assert.ok(!mentioned('£150 bonus', 50))
  assert.ok(!mentioned('£5.50 max', 5))
})

test('parseAiJson reads object, string and chat completion shapes', () => {
  assert.deepEqual(parseAiJson({ response: { offers: [] } }), { offers: [] })
  assert.deepEqual(parseAiJson({ response: '{"offers":[]}' }), { offers: [] })
  assert.deepEqual(parseAiJson({ choices: [{ message: { content: '{"offers":[1]}' } }] }), { offers: [1] })
  assert.throws(() => parseAiJson({}))
})

test('a fully stated offer passes with no warnings', () => {
  const v = toOffer(raw(), source, text, now)
  assert.ok('offer' in v)
  assert.equal(v.offer.id, 'test-casino-deposit_match-10-100-50-10')
  assert.equal(v.offer.operatorUrl, 'https://www.test.example')
  assert.equal(v.offer.ukgcLicence, '39326')
  assert.deepEqual(v.offer.warnings, [])
  assert.equal(v.offer.confidence, 0.9)
})

test('a number not in the text is dropped with a warning, never kept', () => {
  const v = toOffer(raw({ maxBet: 2 }), source, text, now)
  assert.ok('offer' in v)
  assert.equal(v.offer.maxBet, undefined)
  assert.match(v.offer.warnings[0], /maxBet 2 does not appear/)
  assert.equal(v.offer.confidence, 0.8)
})

test('missing required terms drop the offer', () => {
  assert.ok('dropped' in toOffer(raw({ minDeposit: null }), source, text, now))
  assert.ok('dropped' in toOffer(raw({ minDeposit: 0 }), source, text, now), 'a zero must be in the text like any number')
  assert.ok('dropped' in toOffer(raw({ wageringMultiplier: null }), source, text, now))
  assert.ok('dropped' in toOffer(raw({ matchPercent: 300 }), source, text, now))
  assert.ok('dropped' in toOffer(raw({ reward: 'sports' }), source, text, now))
})

test('unstated products, weighting and bonus type are filled with warnings', () => {
  const v = toOffer(raw({ products: [], slotWeightingPct: null, bonusType: null }), source, text, now)
  assert.ok('offer' in v)
  assert.deepEqual(v.offer.products, ['casino'])
  assert.equal(v.offer.bonusType, 'sticky')
  assert.equal(v.offer.warnings.length, 3)
})

test('an unstated slot weighting assumes the favourable 100% and flags the offer as low confidence', () => {
  const v = toOffer(raw({ slotWeightingPct: null }), source, text, now)
  assert.ok('offer' in v)
  assert.equal(v.offer.slotWeightingPct, 100)
  assert.match(v.offer.warnings[0], /most favourable/)
  assert.ok(v.offer.confidence < 0.7)
})

test('rawTerms keeps only sentences that appear in the page', () => {
  const v = toOffer(raw({ rawTerms: 'Licence 39326. Spin winnings are paid in cash with no wagering requirements. 1x wagering only.' }), source, text, now)
  assert.ok('offer' in v)
  assert.equal(v.offer.rawTerms, 'Licence 39326. Spin winnings are paid in cash with no wagering requirements.')
  assert.match(v.offer.warnings[0], /do not appear in the page/)
  const invented = toOffer(raw({ rawTerms: 'No wagering at all.' }), source, text, now)
  assert.ok('offer' in invented)
  assert.equal(invented.offer.rawTerms, '')
})

test('a stated multiplier is never overridden to no wagering', () => {
  assert.ok('dropped' in toOffer(raw({ wageringOn: 'none' }), source, text, now))
  const quoted = raw({ wageringOn: 'none', noWageringQuote: 'Spin winnings are paid in cash with no wagering requirements.' })
  assert.ok('dropped' in toOffer(quoted, source, text, now))
  assert.ok('dropped' in toOffer({ ...quoted, wageringMultiplier: 35 }, source, text, now), 'nor when the page does not print it')
})

test('no wagering needs a quote of the page saying so', () => {
  assert.ok('dropped' in toOffer(raw({ wageringMultiplier: 0, wageringOn: 'none' }), source, text, now))
  assert.ok('dropped' in toOffer(raw({ wageringMultiplier: null, wageringOn: 'none', noWageringQuote: 'No wagering.' }), source, text, now))
})

test('spins need a stated spin value and their wagering decides the kind', () => {
  const spins = raw({
    reward: 'spins', matchPercent: null, maxBonus: null, freeSpinsCount: 50, freeSpinsValue: 0.1, freeSpinsGame: 'Big Bass Bonanza',
    wageringMultiplier: null, wageringOn: null, noWageringQuote: 'spin winnings are paid in cash  with no wagering requirements.',
  })
  const v = toOffer(spins, source, text, now)
  assert.ok('offer' in v)
  assert.equal(v.offer.kind, 'no_wager_spins')
  assert.deepEqual(v.offer.wagering, { multiplier: 0, on: 'none' })
  assert.deepEqual(v.offer.freeSpins, { count: 50, valuePerSpin: 0.1, game: 'Big Bass Bonanza' })
  assert.ok('dropped' in toOffer({ ...spins, freeSpinsValue: null }, source, text, now))
  assert.ok('dropped' in toOffer({ ...spins, noWageringQuote: null }, source, text, now))
  const wagered = toOffer({ ...spins, wageringMultiplier: 10, wageringOn: 'winnings' }, source, text, now)
  assert.ok('offer' in wagered)
  assert.equal(wagered.offer.kind, 'free_spins')
  assert.deepEqual(wagered.offer.wagering, { multiplier: 10, on: 'winnings' })
})

test('daily spins and coin sizes are multiplied from parts the page prints', () => {
  const daily = 'Deposit £10 and get 20 free spins a day for 5 days, 1p coin size on 10 lines. Winnings are paid as cash.'
  const spins = raw({
    reward: 'spins', matchPercent: null, maxBonus: null, freeSpinsPerDay: 20, freeSpinsDays: 5, freeSpinsCoinSize: 0.01, freeSpinsLines: 10,
    wageringMultiplier: 0, wageringOn: 'none', noWageringQuote: 'Winnings are paid as cash',
  })
  const v = toOffer(spins, source, daily, now)
  assert.ok('offer' in v, JSON.stringify(v))
  assert.deepEqual(v.offer.freeSpins, { count: 100, valuePerSpin: 0.1 })
  assert.ok('dropped' in toOffer({ ...spins, freeSpinsDays: 7 }, source, daily, now), 'a part the page does not print is not multiplied')
  assert.ok('dropped' in toOffer({ ...spins, freeSpinsCount: 150 }, source, daily, now), 'a total that disagrees with its parts is not scored')
})

test('a multiplier on the deposit unlocks the spins, so their winnings need their own wagering term', () => {
  const spins = raw({
    reward: 'spins', minDeposit: null, matchPercent: null, maxBonus: null, freeSpinsCount: 50, freeSpinsValue: 0.1, freeSpinsGame: 'Big Bass Bonanza',
    qualifyingStake: 10, wageringMultiplier: 1, wageringOn: 'deposit', noWageringQuote: 'paid in cash with no wagering requirements',
  })
  const v = toOffer(spins, source, text, now)
  assert.ok('offer' in v, JSON.stringify(v))
  assert.deepEqual(v.offer.wagering, { multiplier: 0, on: 'none' })
  assert.equal(v.offer.minDeposit, 10)
  assert.ok(v.offer.warnings.includes('The reward needs £10 staked first; the EV leaves out the expected loss on that stake.'))

  const unstated = toOffer({ ...spins, noWageringQuote: null }, source, text, now)
  assert.ok('dropped' in unstated && unstated.dropped.includes('wagering not stated'), JSON.stringify(unstated))

  const unread = toOffer({ ...spins, minDeposit: 10, qualifyingStake: null, wageringMultiplier: 35 }, source, text, now)
  assert.ok('dropped' in unread, 'a multiplier the page does not print is not taken for an unlocking stake')

  // the stake is still reported when the model gives only the multiplier
  const noStake = toOffer({ ...spins, minDeposit: 10, qualifyingStake: null, wageringMultiplier: 10 }, source, text, now)
  assert.ok('offer' in noStake && noStake.offer.warnings.some((s) => s.includes('needs £100 staked first')), JSON.stringify(noStake))
})

test('spins that need no deposit are a no-deposit offer', () => {
  const spins = raw({
    depositRequired: false, reward: 'spins', minDeposit: null, matchPercent: null, maxBonus: null, freeSpinsCount: 50, freeSpinsValue: 0.1,
    wageringMultiplier: 0, wageringOn: 'none', noWageringQuote: 'paid in cash with no wagering requirements',
  })
  const v = toOffer(spins, source, text, now)
  assert.ok('offer' in v, JSON.stringify(v))
  assert.equal(v.offer.kind, 'no_deposit')
  assert.equal(v.offer.minDeposit, 0)

  // a deposit that is unstated or contradicted is never read as a free offer
  assert.ok('dropped' in toOffer({ ...spins, depositRequired: null }, source, text, now))
  assert.ok('dropped' in toOffer({ ...spins, minDeposit: 10 }, source, text, now))
  assert.ok('dropped' in toOffer({ ...spins, qualifyingStake: 10 }, source, text, now))
  assert.ok('dropped' in toOffer({ ...spins, minDeposit: 15 }, source, text, now), 'even when the page does not print that number')
})

test('an offer in an excluded group or for customers abroad is dropped', () => {
  const v = toOffer(raw({ excludedAs: 'refer_a_friend' }), source, text, now)
  assert.ok('dropped' in v && v.dropped.includes('not scored (refer_a_friend)'), JSON.stringify(v))
  const abroad = toOffer(raw({ forGreatBritain: false }), source, text, now)
  assert.ok('dropped' in abroad && abroad.dropped.includes('outside Great Britain'), JSON.stringify(abroad))
})

test('a fixed bonus for a deposit is dropped', () => {
  const match = toOffer(raw({ reward: 'money' }), source, text, now)
  assert.ok('offer' in match && match.offer.kind === 'deposit_match', JSON.stringify(match))
  const v = toOffer(raw({ reward: 'money', matchPercent: null }), source, text, now)
  assert.ok('dropped' in v && v.dropped.includes('not scored'), JSON.stringify(v))
})

test('a no-deposit offer cannot have its wagering on a deposit', () => {
  const v = toOffer(raw({ depositRequired: false, reward: 'money', minDeposit: null, matchPercent: null, wageringOn: 'deposit' }), source, text, now)
  assert.ok('dropped' in v && v.dropped.includes('wagering base not stated'), JSON.stringify(v))
})

test('a no-deposit offer with no reward is dropped', () => {
  const v = toOffer(raw({ depositRequired: false, reward: 'money', minDeposit: null, matchPercent: null, maxBonus: null }), source, text, now)
  assert.ok('dropped' in v && v.dropped.includes('reward not stated'), JSON.stringify(v))
})

test('readCapped stops reading at the byte cap', async () => {
  assert.equal(await readCapped(new Response('a'.repeat(1000)), 100), 'a'.repeat(100))
  assert.equal(await readCapped(new Response('short'), 100), 'short')
})
