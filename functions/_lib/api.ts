// Response shapes of /api/ev, shared by the Pages Function and the /ev page.
import type { Claim, EvResult, Offer } from '../../lib/ev/types'

export interface OfferRow {
  offer: Offer
  ev: EvResult | null
  firstSeen: string
  lastSeen: string
}

export interface ScanError {
  source: string
  error: string
}

export interface ScanRow {
  id: number
  startedAt: string
  finishedAt: string | null
  sources: number
  offers: number
  errors: ScanError[]
}

export interface OffersResponse {
  offers: OfferRow[]
  lastScan: ScanRow | null
}

export interface ScansResponse {
  scans: ScanRow[]
}

/** A claim with the EV the scanner last gave its offer, when the offer is known. */
export interface LedgerClaim extends Claim {
  expectedEv: number | null
}

export interface ClaimsResponse {
  claims: LedgerClaim[]
}

export type ClaimInput = Omit<Claim, 'id'>
