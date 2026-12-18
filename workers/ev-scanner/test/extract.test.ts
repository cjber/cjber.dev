import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mentioned, parseAiJson, toOffer, type RawOffer } from '../src/extract'
import { htmlToText } from '../src/fetch-page'
import type { Source } from '../src/sources'

const source: Source = { name: 'Test Casino', url: 'https://www.test.example/promotions', mode: 'fetch', termsUrl: 'https://www.test.example/terms' }
const now = '2026-12-18T00:00:00.000Z'
const text =
  'New customers only. Deposit £10 and get a 100% bonus up to £50. 10x wagering on the bonus. Max bet £5. ' +
  'Bonus expires after 30 days. 50 Free Spins on Big Bass Bonanza worth 10p each. Slots contribute 100%. Licence 39326.'

function raw(over: Partial<RawOffer> = {}): RawOffer {
  return {
    title: '100% up to £50', kind: 'deposit_match', newCustomersOnly: true, minDeposit: 10, matchPercent: 100, maxBonus: 50,
    freeSpinsCount: null, freeSpinsValue: null, freeSpinsGame: null, cashbackPercent: null, cashbackMax: null,
    wageringMultiplier: 10, wageringOn: 'bonus', bonusType: 'non_sticky', maxBet: 5, maxCashout: null, expiryDays: 30,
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
  assert.ok('dropped' in toOffer(raw({ wageringMultiplier: null }), source, text, now))
  assert.ok('dropped' in toOffer(raw({ matchPercent: 300 }), source, text, now))
  assert.ok('dropped' in toOffer(raw({ kind: 'sports' }), source, text, now))
})

test('unstated products, weighting and bonus type are filled conservatively with warnings', () => {
  const v = toOffer(raw({ products: [], slotWeightingPct: null, bonusType: null }), source, text, now)
  assert.ok('offer' in v)
  assert.deepEqual(v.offer.products, ['casino'])
  assert.equal(v.offer.slotWeightingPct, 100)
  assert.equal(v.offer.bonusType, 'sticky')
  assert.equal(v.offer.warnings.length, 3)
})

test('no-wager spins need a stated spin value and get no wagering', () => {
  const spins = raw({ kind: 'no_wager_spins', matchPercent: null, maxBonus: null, freeSpinsCount: 50, freeSpinsValue: 0.1, freeSpinsGame: 'Big Bass Bonanza', wageringMultiplier: null, wageringOn: null })
  const v = toOffer(spins, source, text, now)
  assert.ok('offer' in v)
  assert.deepEqual(v.offer.wagering, { multiplier: 0, on: 'none' })
  assert.deepEqual(v.offer.freeSpins, { count: 50, valuePerSpin: 0.1, game: 'Big Bass Bonanza' })
  assert.ok('dropped' in toOffer({ ...spins, freeSpinsValue: null }, source, text, now))
})
