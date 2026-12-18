'use client'

import { Fragment, useState } from 'react'
import type { OfferRow } from '@/functions/_lib/api'
import type { Offer } from '@/lib/ev/types'
import { evTone, gbp, pct } from './format'
import { ResultCard } from './result-card'
import { Button } from './ui'

const th = 'px-2 py-2 text-left font-normal text-[11px] uppercase tracking-wider text-muted-foreground whitespace-nowrap'
const td = 'px-2 py-2 align-top whitespace-nowrap'

export function OffersTable({
  rows,
  claimedOperators,
  onCalculate,
  onLogClaim,
}: {
  rows: OfferRow[]
  claimedOperators: Set<string>
  onCalculate: (offer: Offer) => void
  onLogClaim: (row: OfferRow) => void
}) {
  const [showClaimed, setShowClaimed] = useState(false)
  const [showNegative, setShowNegative] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  const visible = rows.filter(
    (r) =>
      (showClaimed || !claimedOperators.has(r.offer.operator.toLowerCase())) &&
      (showNegative || (r.ev !== null && r.ev.ev > 0)),
  )

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showClaimed} onChange={(e) => setShowClaimed(e.target.checked)} />
          show claimed operators
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showNegative} onChange={(e) => setShowNegative(e.target.checked)} />
          show negative or unscored EV
        </label>
        <span>
          {visible.length} of {rows.length}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full font-mono text-sm">
          <thead className="border-b border-border">
            <tr>
              <th className={th}>Operator</th>
              <th className={th}>Offer</th>
              <th className={`${th} text-right`}>EV</th>
              <th className={`${th} text-right`}>EV/£</th>
              <th className={`${th} text-right`}>P(profit)</th>
              <th className={`${th} text-right`}>P(bust)</th>
              <th className={`${th} text-right`}>Deposit</th>
              <th className={th}>Slot @ stake</th>
              <th className={`${th} text-right`}>Turnover</th>
              <th className={`${th} text-right`}>Min</th>
              <th className={th}>Warn</th>
              <th className={`${th} text-right`}>Conf</th>
              <th className={th}>Links</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/40">
            {visible.map((row) => {
              const { offer, ev } = row
              const isOpen = open === offer.id
              return (
                <Fragment key={offer.id}>
                  <tr
                    className="cursor-pointer hover:bg-card"
                    onClick={() => setOpen(isOpen ? null : offer.id)}
                    aria-expanded={isOpen}
                  >
                    <td className={td}>
                      <span className="text-muted-foreground mr-1">{isOpen ? '-' : '+'}</span>
                      {offer.operator}
                    </td>
                    <td className="px-2 py-2 align-top min-w-56">{offer.title}</td>
                    <td className={`${td} text-right ${evTone(ev?.ev)}`}>{gbp(ev?.ev)}</td>
                    <td className={`${td} text-right`}>{gbp(ev?.evPerPoundDeposited)}</td>
                    <td className={`${td} text-right`}>{pct(ev?.pProfit)}</td>
                    <td className={`${td} text-right`}>{pct(ev?.pBust)}</td>
                    <td className={`${td} text-right`}>{gbp(ev?.recommended.deposit)}</td>
                    <td className={td}>
                      {ev?.recommended.slot ? `${ev.recommended.slot.name} @ ${gbp(ev.recommended.stake)}` : '-'}
                    </td>
                    <td className={`${td} text-right`}>{gbp(ev?.turnover)}</td>
                    <td className={`${td} text-right`}>{ev ? Math.round(ev.minutes) : '-'}</td>
                    <td className={`${td} ${offer.warnings.length ? 'text-primary' : 'text-muted-foreground'}`}>
                      {offer.warnings.length || '-'}
                    </td>
                    <td className={`${td} text-right ${offer.confidence < 0.7 ? 'text-primary' : ''}`}>
                      {pct(offer.confidence)}
                    </td>
                    <td className={td} onClick={(e) => e.stopPropagation()}>
                      <a href={offer.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:text-primary">
                        source
                      </a>
                      {offer.termsUrl && (
                        <a href={offer.termsUrl} target="_blank" rel="noopener noreferrer" className="ml-2 hover:text-primary">
                          terms
                        </a>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={13} className="px-2 pb-4 pt-1">
                        <OfferDetail row={row} onCalculate={onCalculate} onLogClaim={onLogClaim} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={13} className="px-2 py-6 text-center text-muted-foreground">
                  No offers match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function OfferDetail({
  row,
  onCalculate,
  onLogClaim,
}: {
  row: OfferRow
  onCalculate: (offer: Offer) => void
  onLogClaim: (row: OfferRow) => void
}) {
  const { offer, ev } = row
  const terms = [
    `${offer.wagering.multiplier}x wagering on ${offer.wagering.on.replace(/_/g, ' ')}`,
    `${offer.bonusType.replace('_', '-')} bonus`,
    `min deposit ${gbp(offer.minDeposit)}`,
    offer.maxBet != null && `max bet ${gbp(offer.maxBet)}`,
    offer.maxCashout != null && `max cashout ${gbp(offer.maxCashout)}`,
    offer.expiryDays != null && `expires in ${offer.expiryDays} days`,
    `slots weighted ${offer.slotWeightingPct}%`,
    offer.ukgcLicence && `UKGC ${offer.ukgcLicence}`,
  ].filter(Boolean)
  return (
    <div className="space-y-3 whitespace-normal">
      <p className="text-xs text-muted-foreground">{terms.join(' · ')}</p>
      {ev ? <ResultCard result={ev} warnings={offer.warnings} /> : <p className="text-sm text-muted-foreground">Not scored.</p>}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-primary">Raw terms</summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-card p-3 text-xs">{offer.rawTerms}</pre>
      </details>
      <div className="flex gap-2">
        <Button onClick={() => onCalculate(offer)}>Open in calculator</Button>
        <Button onClick={() => onLogClaim(row)} title="Prefills the ledger with this offer and its EV at the recommended deposit">Log claim</Button>
      </div>
    </div>
  )
}
