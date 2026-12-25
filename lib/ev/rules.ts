import type { Offer } from './types'

// UKGC social responsibility code 5.1.1 (LCCP), in force from 19 January 2026:
// https://www.gamblingcommission.gov.uk/licensees-and-businesses/lccp/condition/5-1-1-sr-code
// https://www.gamblingcommission.gov.uk/news/article/gambling-promotions-to-be-safer-and-simpler
const SR_CODE = 'UKGC SR code 5.1.1, in force from 19 January 2026'
const MAX_WAGERING_ON_BONUS = 10
const LOW_CONFIDENCE = 0.7

/** wagering as a multiple of the bonus funds, the unit the 10x cap is written in */
function wageringOnBonus(offer: Offer): number | null {
  const { multiplier, on } = offer.wagering
  if (on === 'none' || multiplier <= 0) return 0
  if (on !== 'deposit_plus_bonus' && on !== 'deposit') return multiplier
  const pct = offer.matchPercent
  if (!pct) return null
  // per pound of bonus there are 100 / pct pounds of deposit to wager as well
  return on === 'deposit' ? (multiplier * 100) / pct : multiplier * (1 + 100 / pct)
}

function missingTerms(offer: Offer): string[] {
  const missing: string[] = []
  if (!offer.rawTerms.trim()) missing.push('key terms text')
  if (!offer.termsUrl) missing.push('terms link')
  if (offer.kind === 'deposit_match') {
    if (offer.matchPercent === undefined) missing.push('match percent')
    if (offer.maxBonus === undefined) missing.push('maximum bonus')
  }
  if ((offer.kind === 'free_spins' || offer.kind === 'no_wager_spins') && !offer.freeSpins) missing.push('spin count and value')
  if (offer.kind === 'no_deposit' && !offer.freeSpins && offer.maxBonus === undefined) missing.push('bonus amount')
  if (offer.kind === 'cashback' && !offer.cashback) missing.push('cashback percent')
  if (offer.freeSpins && !offer.freeSpins.game) missing.push('spins game')
  if (offer.wagering.multiplier > 0 && offer.maxBet === undefined) missing.push('max bet')
  if (offer.expiryDays === undefined) missing.push('expiry')
  return missing
}

export function complianceWarnings(offer: Offer): string[] {
  const warnings: string[] = []
  const onBonus = wageringOnBonus(offer)
  if (onBonus === null) {
    warnings.push(`Wagering is on deposit or deposit plus bonus with no match percent, so the 10x cap (${SR_CODE}) cannot be checked.`)
  } else if (onBonus > MAX_WAGERING_ON_BONUS) {
    const { multiplier, on } = offer.wagering
    const how = on === 'deposit_plus_bonus' ? ` (${multiplier}x deposit plus bonus)` : on === 'deposit' ? ` (${multiplier}x deposit)` : ''
    warnings.push(
      `Wagering of ${+onBonus.toFixed(1)}x the bonus funds${how} breaks the ${MAX_WAGERING_ON_BONUS}x cap (${SR_CODE}): the terms may be out of date or misread.`,
    )
  }
  if (new Set(offer.products).size > 1) {
    warnings.push(`The offer spans ${offer.products.join(' and ')}: an incentive across more than one product is banned (${SR_CODE}).`)
  }
  if (offer.confidence < LOW_CONFIDENCE) {
    warnings.push(`Low extraction confidence (${Math.round(offer.confidence * 100)}%): check every number against the terms.`)
  }
  const missing = missingTerms(offer)
  if (missing.length) warnings.push(`Missing from the terms: ${missing.join(', ')}.`)
  if (offer.slotWeightingPct <= 0 && offer.wagering.multiplier > 0) {
    warnings.push('Slots contribute 0% to wagering, so the bonus cannot be cleared on slots.')
  }
  if (!offer.ukgcLicence) warnings.push('No UKGC account number found: confirm the operator on the Gambling Commission public register.')
  return warnings
}
