'use client'

import { Fragment, useState } from 'react'
import type { OfferRow } from '@/functions/_lib/api'
import type { EvResult, Offer } from '@/lib/ev/types'
import { evTone, gbp, pct } from './format'
import { ResultCard } from './result-card'
import { Button } from './ui'

const th = 'px-2 py-2 text-left font-normal text-[11px] uppercase tracking-wider text-muted-foreground whitespace-nowrap'
const td = 'px-2 py-2 align-top whitespace-nowrap'

const perHour = (ev: EvResult | null) => (ev && ev.minutes > 0 ? ev.ev / (ev.minutes / 60) : null)

// Each sortable column, with the direction a first click sorts it in: the better end first.
const SORTS = {
  ev: { label: 'Profit (EV)', title: 'Expected profit in pounds over many plays', value: (r: OfferRow) => r.ev?.ev ?? null, desc: true },
  perPound: { label: 'Per £1', title: 'Expected profit per £1 deposited', value: (r: OfferRow) => r.ev?.evPerPoundDeposited ?? null, desc: true },
  perHour: { label: 'Per hour', title: 'Expected profit per hour of play at the recommended stake', value: (r: OfferRow) => perHour(r.ev), desc: true },
  pProfit: { label: 'Chance of profit', title: 'Chance of ending ahead', value: (r: OfferRow) => r.ev?.pProfit ?? null, desc: true },
  pBust: { label: 'Chance of losing deposit', title: 'Chance the balance runs out before wagering clears', value: (r: OfferRow) => r.ev?.pBust ?? null, desc: false },
  deposit: { label: 'Deposit', title: 'Recommended deposit', value: (r: OfferRow) => r.ev?.recommended.deposit ?? null, desc: false },
  minutes: { label: 'Minutes', title: 'Expected minutes of play', value: (r: OfferRow) => r.ev?.minutes ?? null, desc: false },
  confidence: { label: 'Conf', title: 'How sure the extraction is of the terms', value: (r: OfferRow) => r.offer.confidence, desc: true },
} satisfies Record<string, { label: string; title: string; value: (r: OfferRow) => number | null; desc: boolean }>
type SortKey = keyof typeof SORTS

const isPositive = (r: OfferRow) => r.ev !== null && r.ev.ev > 0

// Sorts by the chosen column with unknown values last, keeping +EV offers above the rest.
export function sortRows(rows: OfferRow[], key: SortKey, desc: boolean): OfferRow[] {
  const value = SORTS[key].value
  const byColumn = (a: OfferRow, b: OfferRow) => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return (x === null ? 1 : 0) - (y === null ? 1 : 0)
    return desc ? y - x : x - y
  }
  return [...rows].sort((a, b) => Number(isPositive(b)) - Number(isPositive(a)) || byColumn(a, b))
}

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
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'ev', desc: true })
  const [open, setOpen] = useState<string | null>(null)

  const visible = sortRows(
    rows.filter((r) => showClaimed || !claimedOperators.has(r.offer.operator.toLowerCase())),
    sort.key,
    sort.desc,
  )
  const firstRest = visible.findIndex((r) => !isPositive(r))
  const positiveCount = firstRest === -1 ? visible.length : firstRest

  const header = (key: SortKey) => {
    const active = sort.key === key
    return (
      <th className={`${th} text-right`} title={SORTS[key].title} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          type="button"
          className={`uppercase tracking-wider hover:text-primary ${active ? 'text-foreground' : ''}`}
          onClick={() => setSort(active ? { key, desc: !sort.desc } : { key, desc: SORTS[key].desc })}
        >
          {SORTS[key].label}
          {active ? (sort.desc ? ' ↓' : ' ↑') : ''}
        </button>
      </th>
    )
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showClaimed} onChange={(e) => setShowClaimed(e.target.checked)} />
          show claimed operators
        </label>
        <span>
          {positiveCount} +EV, {visible.length - positiveCount} other, of {rows.length}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full font-mono text-sm">
          <thead className="border-b border-border">
            <tr>
              <th className={th}>Operator</th>
              <th className={th}>Offer</th>
              {header('ev')}
              {header('perPound')}
              {header('perHour')}
              {header('pProfit')}
              {header('pBust')}
              {header('deposit')}
              <th className={th}>Slot @ stake</th>
              <th className={`${th} text-right`}>Turnover</th>
              {header('minutes')}
              <th className={th}>Warn</th>
              {header('confidence')}
              <th className={th}>Links</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/40">
            {visible.map((row, i) => {
              const { offer, ev } = row
              const isOpen = open === offer.id
              const rest = i >= positiveCount
              return (
                <Fragment key={offer.id}>
                  {i === positiveCount && (
                    <tr>
                      <td colSpan={14} className="px-2 pb-1 pt-4 text-[11px] uppercase tracking-wider text-muted-foreground">
                        Negative or unscored EV
                      </td>
                    </tr>
                  )}
                  <tr
                    className={`cursor-pointer hover:bg-card ${rest ? 'opacity-60' : ''}`}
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
                    <td className={`${td} text-right`}>{gbp(perHour(ev))}</td>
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
                      <td colSpan={14} className="px-2 pb-4 pt-1">
                        <OfferDetail row={row} onCalculate={onCalculate} onLogClaim={onLogClaim} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={14} className="px-2 py-6 text-center text-muted-foreground">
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
