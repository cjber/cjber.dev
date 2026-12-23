'use client'

import { useState, type FormEvent } from 'react'
import { evaluateOffer } from '@/lib/ev/engine'
import { complianceWarnings } from '@/lib/ev/rules'
import { SLOTS } from '@/lib/ev/slots'
import type { BonusType, EvResult, Offer, OfferKind, WageringBase } from '@/lib/ev/types'
import { ResultCard } from './result-card'
import { Button, ErrorLine, Field, inputClass } from './ui'

const KINDS: OfferKind[] = ['deposit_match', 'free_spins', 'no_deposit', 'cashback', 'no_wager_spins']
const BASES: WageringBase[] = ['bonus', 'deposit', 'deposit_plus_bonus', 'winnings', 'none']
const BONUS_TYPES: BonusType[] = ['sticky', 'non_sticky', 'cash']

type Form = {
  kind: OfferKind
  bonusType: BonusType
  wageringOn: WageringBase
  minDeposit: string
  deposit: string
  matchPercent: string
  maxBonus: string
  spinCount: string
  spinValue: string
  spinGame: string
  cashbackPercent: string
  cashbackMax: string
  wagering: string
  maxBet: string
  maxCashout: string
  expiryDays: string
  slotWeightingPct: string
  eligibleGames: string
  excludedGames: string
}

const str = (n: number | undefined) => (n === undefined ? '' : String(n))

function toForm(o?: Offer): Form {
  return {
    kind: o?.kind ?? 'deposit_match',
    bonusType: o?.bonusType ?? 'sticky',
    wageringOn: o?.wagering.on ?? 'bonus',
    minDeposit: str(o?.minDeposit ?? 10),
    deposit: '',
    matchPercent: str(o ? o.matchPercent : 100),
    maxBonus: str(o ? o.maxBonus : 100),
    spinCount: str(o?.freeSpins?.count),
    spinValue: str(o?.freeSpins?.valuePerSpin),
    spinGame: o?.freeSpins?.game ?? '',
    cashbackPercent: str(o?.cashback?.percent),
    cashbackMax: str(o?.cashback?.max),
    wagering: str(o?.wagering.multiplier ?? 10),
    maxBet: str(o ? o.maxBet : 5),
    maxCashout: str(o?.maxCashout),
    expiryDays: str(o?.expiryDays),
    slotWeightingPct: str(o?.slotWeightingPct ?? 100),
    eligibleGames: o?.eligibleGames?.join(', ') ?? '',
    excludedGames: o?.excludedGames?.join(', ') ?? '',
  }
}

function num(value: string, label: string): number | undefined {
  if (!value.trim()) return undefined
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be a number of 0 or more`)
  return n
}

const list = (value: string) => {
  const items = value.split(',').map((s) => s.trim()).filter(Boolean)
  return items.length ? items : undefined
}

function toOffer(f: Form, base?: Offer): Offer {
  if (f.kind === 'no_deposit' && f.wageringOn === 'deposit') throw new Error('A no-deposit offer has no deposit to wager: choose another wagering base')
  const spinCount = num(f.spinCount, 'Spin count')
  const cashbackPercent = num(f.cashbackPercent, 'Cashback %')
  return {
    id: base?.id ?? 'calculator',
    operator: base?.operator ?? 'Calculator',
    operatorUrl: base?.operatorUrl ?? '',
    ukgcLicence: base?.ukgcLicence,
    title: base?.title ?? 'Calculator',
    sourceUrl: base?.sourceUrl ?? '',
    termsUrl: base?.termsUrl,
    kind: f.kind,
    newCustomersOnly: base?.newCustomersOnly ?? true,
    minDeposit: num(f.minDeposit, 'Min deposit') ?? 0,
    matchPercent: num(f.matchPercent, 'Match %'),
    maxBonus: num(f.maxBonus, 'Max bonus'),
    freeSpins: spinCount ? { count: spinCount, valuePerSpin: num(f.spinValue, 'Spin value') ?? 0.1, game: f.spinGame.trim() || undefined } : undefined,
    cashback: cashbackPercent ? { percent: cashbackPercent, max: num(f.cashbackMax, 'Cashback max') } : undefined,
    wagering: { multiplier: num(f.wagering, 'Wagering') ?? 0, on: f.wageringOn },
    bonusType: f.bonusType,
    maxBet: num(f.maxBet, 'Max bet'),
    maxCashout: num(f.maxCashout, 'Max cashout'),
    expiryDays: num(f.expiryDays, 'Expiry days'),
    eligibleGames: list(f.eligibleGames),
    excludedGames: list(f.excludedGames),
    slotWeightingPct: num(f.slotWeightingPct, 'Slot weighting') ?? 100,
    rawTerms: base?.rawTerms ?? '',
    extractedAt: base?.extractedAt ?? new Date().toISOString(),
    confidence: base?.confidence ?? 1,
    warnings: [],
    // the calculator scores a casino offer; a loaded offer keeps what the scanner found
    products: base?.products ?? ['casino'],
  }
}

/** Remount with a new `key` to load a different offer. */
export function Calculator({ initial }: { initial?: Offer }) {
  const [form, setForm] = useState<Form>(() => toForm(initial))
  const [out, setOut] = useState<{ result: EvResult; warnings: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof Form>(key: K) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value as Form[K] }))

  function run(e: FormEvent) {
    e.preventDefault()
    try {
      const offer = toOffer(form, initial)
      const result = evaluateOffer(offer, { slots: SLOTS, deposit: num(form.deposit, 'Deposit'), seed: 1 })
      setOut({ result, warnings: complianceWarnings(offer) })
      setError(null)
    } catch (err) {
      setOut(null)
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const text = (key: keyof Form, label: string, placeholder?: string) => (
    <Field label={label}>
      <input className={inputClass} inputMode="decimal" value={form[key]} onChange={set(key)} placeholder={placeholder} />
    </Field>
  )

  return (
    <form onSubmit={run} className="space-y-4">
      {initial && <p className="font-mono text-xs text-muted-foreground">Loaded: {initial.operator}, {initial.title}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Kind">
          <select className={inputClass} value={form.kind} onChange={set('kind')}>
            {KINDS.map((k) => (
              <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
            ))}
          </select>
        </Field>
        <Field label="Bonus type">
          <select className={inputClass} value={form.bonusType} onChange={set('bonusType')}>
            {BONUS_TYPES.map((k) => (
              <option key={k} value={k}>{k.replace('_', '-')}</option>
            ))}
          </select>
        </Field>
        {text('wagering', 'Wagering x')}
        <Field label="Wagering on">
          <select className={inputClass} value={form.wageringOn} onChange={set('wageringOn')}>
            {BASES.map((k) => (
              <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
            ))}
          </select>
        </Field>
        {text('minDeposit', 'Min deposit £')}
        {text('deposit', 'Deposit £', 'best')}
        {text('matchPercent', 'Match %')}
        {text('maxBonus', 'Max bonus £')}
        {text('spinCount', 'Free spins')}
        {text('spinValue', 'Spin value £')}
        <Field label="Spin game">
          <input className={inputClass} value={form.spinGame} onChange={set('spinGame')} />
        </Field>
        {text('maxBet', 'Max bet £')}
        {text('cashbackPercent', 'Cashback %')}
        {text('cashbackMax', 'Cashback max £')}
        {text('maxCashout', 'Max cashout £')}
        {text('expiryDays', 'Expiry days')}
        {text('slotWeightingPct', 'Slot weighting %')}
        <Field label="Eligible games" className="col-span-2 sm:col-span-3">
          <input className={inputClass} value={form.eligibleGames} onChange={set('eligibleGames')} placeholder="comma separated, empty for all" />
        </Field>
        <Field label="Excluded games" className="col-span-2 sm:col-span-4">
          <input className={inputClass} value={form.excludedGames} onChange={set('excludedGames')} placeholder="comma separated" />
        </Field>
      </div>
      <Button type="submit">Calculate</Button>
      <ErrorLine error={error} />
      {out && <ResultCard result={out.result} warnings={out.warnings} />}
    </form>
  )
}
