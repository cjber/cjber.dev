'use client'

import { useState, type FormEvent } from 'react'
import type { ClaimInput } from '@/functions/_lib/api'
import { CLAIM_STATUSES, type Claim, type ClaimStatus } from '@/lib/ev/types'
import { api } from './api'
import { evTone, gbp, when } from './format'
import { Button, ErrorLine, Field, Stat, inputClass } from './ui'

const SETTLED = new Set<ClaimStatus>(['withdrawn', 'busted'])
/** Planned and voided claims moved no money. */
const COUNTED = new Set<ClaimStatus>(['playing', 'withdrawn', 'busted'])

export type ClaimDraft = Partial<ClaimInput>

type Form = { offerId: string; operator: string; claimedAt: string; deposit: string; bonus: string; cashout: string; status: ClaimStatus; notes: string; expectedEv: string }

const today = () => new Date().toISOString().slice(0, 10)

function toForm(d: ClaimDraft = {}): Form {
  return {
    offerId: d.offerId ?? '',
    operator: d.operator ?? '',
    claimedAt: d.claimedAt?.slice(0, 10) ?? today(),
    deposit: d.deposit === undefined ? '' : String(d.deposit),
    bonus: d.bonus === undefined ? '' : String(d.bonus),
    cashout: d.cashout == null ? '' : String(d.cashout),
    status: d.status ?? 'planned',
    notes: d.notes ?? '',
    expectedEv: d.expectedEv == null ? '' : String(d.expectedEv),
  }
}

function toInput(f: Form): ClaimInput {
  const money = (v: string, label: string, fallback: number) => {
    if (!v.trim()) return fallback
    const n = Number(v)
    if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be a number of 0 or more`)
    return n
  }
  const expectedEv = f.expectedEv.trim() ? Number(f.expectedEv) : null
  if (expectedEv !== null && !Number.isFinite(expectedEv)) throw new Error('Expected EV must be a number')
  if (!f.operator.trim()) throw new Error('Operator is required')
  return {
    offerId: f.offerId.trim() || null,
    operator: f.operator.trim(),
    claimedAt: new Date(`${f.claimedAt}T12:00:00Z`).toISOString(),
    deposit: money(f.deposit, 'Deposit', 0),
    bonus: money(f.bonus, 'Bonus', 0),
    cashout: f.cashout.trim() ? money(f.cashout, 'Cashout', 0) : null,
    status: f.status,
    notes: f.notes,
    expectedEv,
  }
}

const profit = (c: Claim) => (c.cashout ?? 0) - c.deposit

function totals(claims: Claim[]) {
  const counted = claims.filter((c) => COUNTED.has(c.status))
  const settled = counted.filter((c) => SETTLED.has(c.status))
  const scored = settled.filter((c) => c.expectedEv !== null)
  const sum = (xs: Claim[], f: (c: Claim) => number) => xs.reduce((s, c) => s + f(c), 0)
  return {
    deposited: sum(counted, (c) => c.deposit),
    cashedOut: sum(counted, (c) => c.cashout ?? 0),
    net: sum(settled, profit),
    settled: settled.length,
    realised: sum(scored, profit),
    expected: sum(scored, (c) => c.expectedEv ?? 0),
    scored: scored.length,
  }
}

function byOperator(claims: Claim[]) {
  const groups = new Map<string, Claim[]>()
  for (const c of claims) groups.set(c.operator, [...(groups.get(c.operator) ?? []), c])
  return [...groups].map(([operator, cs]) => ({ operator, claims: cs.length, ...totals(cs) })).sort((a, b) => b.net - a.net)
}

/** Remount with a new `key` to load a draft into the form. */
export function Ledger({ claims, draft, onChanged }: { claims: Claim[]; draft?: ClaimDraft; onChanged: () => Promise<void> }) {
  const [form, setForm] = useState<Form>(() => toForm(draft))
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const t = totals(claims)

  const set = <K extends keyof Form>(key: K) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value as Form[K] }))

  async function mutate(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      await onChanged()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const ok = await mutate(() => {
      const body = toInput(form)
      return editing ? api(`claims/${encodeURIComponent(editing)}`, { method: 'PATCH', body }) : api('claims', { method: 'POST', body })
    })
    if (ok) {
      setEditing(null)
      setForm(toForm())
    }
  }

  function startEdit(c: Claim) {
    setEditing(c.id)
    setForm(toForm(c))
  }

  function remove(c: Claim) {
    if (!confirm(`Delete the ${c.operator} claim?`)) return
    void mutate(() => api(`claims/${encodeURIComponent(c.id)}`, { method: 'DELETE' }))
  }

  const amount = (key: 'deposit' | 'bonus' | 'cashout', label: string) => (
    <Field label={label}>
      <input className={inputClass} inputMode="decimal" value={form[key]} onChange={set(key)} />
    </Field>
  )

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl border border-border bg-card p-4">
        <Stat label="Deposited" value={gbp(t.deposited)} />
        <Stat label="Cashed out" value={gbp(t.cashedOut)} />
        <Stat label={`Net P&L (${t.settled} settled)`} value={gbp(t.net)} className={evTone(t.net)} />
        <Stat
          label={`Realised vs expected (${t.scored})`}
          value={
            <>
              <span className={evTone(t.realised)}>{gbp(t.realised)}</span>
              <span className="text-muted-foreground"> vs </span>
              <span className={evTone(t.expected)}>{gbp(t.expected)}</span>
            </>
          }
        />
      </div>

      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Operator">
            <input className={inputClass} value={form.operator} onChange={set('operator')} />
          </Field>
          <Field label="Date">
            <input className={inputClass} type="date" value={form.claimedAt} onChange={set('claimedAt')} />
          </Field>
          {amount('deposit', 'Deposit £')}
          {amount('bonus', 'Bonus £')}
          {amount('cashout', 'Cashout £')}
          <Field label="Status">
            <select className={inputClass} value={form.status} onChange={set('status')}>
              {CLAIM_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Expected EV £">
            <input className={inputClass} inputMode="decimal" value={form.expectedEv} onChange={set('expectedEv')} placeholder="optional" />
          </Field>
          <Field label="Offer id">
            <input className={inputClass} value={form.offerId} onChange={set('offerId')} placeholder="optional" />
          </Field>
          <Field label="Notes" className="col-span-2 sm:col-span-4">
            <input className={inputClass} value={form.notes} onChange={set('notes')} />
          </Field>
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          Log claim fills Expected EV with the offer&apos;s EV at its recommended deposit, saved with the claim. Change it if you deposit a different amount.
        </p>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{editing ? 'Save claim' : 'Add claim'}</Button>
          {editing && (
            <Button
              onClick={() => {
                setEditing(null)
                setForm(toForm())
              }}
            >
              Cancel
            </Button>
          )}
        </div>
        <ErrorLine error={error} />
      </form>

      {claims.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full font-mono text-sm">
            <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-2 py-2 text-left font-normal">Date</th>
                <th className="px-2 py-2 text-left font-normal">Operator</th>
                <th className="px-2 py-2 text-left font-normal">Status</th>
                <th className="px-2 py-2 text-right font-normal">Deposit</th>
                <th className="px-2 py-2 text-right font-normal">Bonus</th>
                <th className="px-2 py-2 text-right font-normal">Cashout</th>
                <th className="px-2 py-2 text-right font-normal">P&amp;L</th>
                <th className="px-2 py-2 text-right font-normal">Exp. EV</th>
                <th className="px-2 py-2 text-left font-normal">Notes</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {claims.map((c) => (
                <tr key={c.id} className={editing === c.id ? 'bg-card' : undefined}>
                  <td className="px-2 py-2 whitespace-nowrap">{when(c.claimedAt).split(',')[0]}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{c.operator}</td>
                  <td className="px-2 py-2">{c.status}</td>
                  <td className="px-2 py-2 text-right">{gbp(c.deposit)}</td>
                  <td className="px-2 py-2 text-right">{gbp(c.bonus)}</td>
                  <td className="px-2 py-2 text-right">{gbp(c.cashout)}</td>
                  <td className={`px-2 py-2 text-right ${SETTLED.has(c.status) ? evTone(profit(c)) : 'text-muted-foreground'}`}>
                    {SETTLED.has(c.status) ? gbp(profit(c)) : '-'}
                  </td>
                  <td className="px-2 py-2 text-right">{gbp(c.expectedEv)}</td>
                  <td className="px-2 py-2 text-muted-foreground max-w-48 truncate" title={c.notes}>{c.notes}</td>
                  <td className="px-2 py-2 whitespace-nowrap text-right">
                    <Button onClick={() => startEdit(c)} disabled={busy}>Edit</Button>{' '}
                    <Button onClick={() => remove(c)} disabled={busy}>Delete</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {claims.length > 0 && (
        <div>
          <h3 className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground mb-2">By operator</h3>
          <ul className="divide-y divide-border/40 font-mono text-sm">
            {byOperator(claims).map((o) => (
              <li key={o.operator} className="flex flex-wrap justify-between gap-x-4 py-1.5">
                <span>{o.operator}</span>
                <span className="text-muted-foreground">
                  {o.claims} claim{o.claims === 1 ? '' : 's'} · deposited {gbp(o.deposited)} · out {gbp(o.cashedOut)} ·{' '}
                  <span className={evTone(o.net)}>net {gbp(o.net)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
