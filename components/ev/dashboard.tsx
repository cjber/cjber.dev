'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ClaimsResponse, OfferRow, OffersResponse, ScanRow, ScansResponse } from '@/functions/_lib/api'
import type { Claim, Offer } from '@/lib/ev/types'
import { api } from './api'
import { Calculator } from './calculator'
import { when } from './format'
import { Ledger, type ClaimDraft } from './ledger'
import { OffersTable } from './offers-table'
import { ScanStatus } from './scan-status'
import { ErrorLine, Section } from './ui'

type Load<T> = { data: T | null; error: string | null }
const loading = { data: null, error: null }

async function load<T>(path: string): Promise<Load<T>> {
  try {
    return { data: await api<T>(path), error: null }
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : String(err) }
  }
}

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

export function EvDashboard() {
  const [offers, setOffers] = useState<Load<OffersResponse>>(loading)
  const [scans, setScans] = useState<Load<ScansResponse>>(loading)
  const [claims, setClaims] = useState<Load<ClaimsResponse>>(loading)
  // Bumping a key remounts the calculator or ledger form with the chosen offer loaded.
  const [calc, setCalc] = useState<{ key: number; offer?: Offer }>({ key: 0 })
  const [draft, setDraft] = useState<{ key: number; claim?: ClaimDraft }>({ key: 0 })

  const reloadClaims = useCallback(async () => setClaims(await load<ClaimsResponse>('claims')), [])

  useEffect(() => {
    void load<OffersResponse>('offers').then(setOffers)
    void load<ScansResponse>('scans').then(setScans)
    void load<ClaimsResponse>('claims').then(setClaims)
  }, [])

  const ledger: Claim[] = useMemo(() => claims.data?.claims ?? [], [claims.data])
  const claimedOperators = useMemo(
    () => new Set(ledger.filter((c) => c.status !== 'voided').map((c) => c.operator.toLowerCase())),
    [ledger],
  )

  const openCalculator = (offer: Offer) => {
    setCalc((c) => ({ key: c.key + 1, offer }))
    scrollTo('calculator')
  }
  const logClaim = ({ offer, ev }: OfferRow) => {
    const deposit = ev?.recommended.deposit ?? offer.minDeposit
    const bonus = offer.matchPercent && offer.kind === 'deposit_match' ? Math.min(deposit * (offer.matchPercent / 100), offer.maxBonus ?? Infinity) : 0
    setDraft((d) => ({ key: d.key + 1, claim: { offerId: offer.id, operator: offer.operator, deposit, bonus, status: 'planned', expectedEv: ev?.ev ?? null } }))
    scrollTo('ledger')
  }

  const lastScan: ScanRow | null = offers.data?.lastScan ?? null

  return (
    <div className="min-h-screen bg-background text-foreground px-5 py-8 sm:p-8 [color-scheme:dark]">
      <div className="max-w-6xl mx-auto w-full min-w-0">
        <div className="mb-8 flex items-baseline justify-between">
          <h1 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Casino offer EV</h1>
          <Link href="/" className="font-mono text-sm text-muted-foreground hover:text-primary transition-colors">
            ← home
          </Link>
        </div>
        <p className="mb-10 font-mono text-sm text-muted-foreground">
          Figures are expected value over many plays, not guaranteed profit. Any single claim can lose its deposit.
        </p>

        <Section
          title="Offers"
          aside={lastScan && <span className="font-mono text-xs text-muted-foreground">scanned {when(lastScan.startedAt)}</span>}
        >
          <ErrorLine error={offers.error} />
          {offers.data ? (
            <OffersTable rows={offers.data.offers} claimedOperators={claimedOperators} onCalculate={openCalculator} onLogClaim={logClaim} />
          ) : (
            !offers.error && <p className="font-mono text-sm text-muted-foreground">Loading.</p>
          )}
        </Section>

        <div id="calculator" className="scroll-mt-8">
          <Section title="Calculator">
            <Calculator key={calc.key} initial={calc.offer} />
          </Section>
        </div>

        <div id="ledger" className="scroll-mt-8">
          <Section title="Ledger">
            <ErrorLine error={claims.error} />
            {claims.data && <Ledger key={draft.key} claims={ledger} draft={draft.claim} onChanged={reloadClaims} />}
          </Section>
        </div>

        <Section title="Scans">
          <ErrorLine error={scans.error} />
          {scans.data && <ScanStatus scans={scans.data.scans} />}
        </Section>
      </div>
    </div>
  )
}
