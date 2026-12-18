import type { EvResult } from '@/lib/ev/types'
import { evTone, gbp, pct } from './format'
import { Stat } from './ui'

export function ResultCard({ result, warnings = [] }: { result: EvResult; warnings?: string[] }) {
  const { recommended: rec } = result
  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Stat label="EV" value={gbp(result.ev)} className={evTone(result.ev)} />
        <Stat label="EV per £" value={gbp(result.evPerPoundDeposited)} />
        <Stat label="P(profit)" value={pct(result.pProfit)} />
        <Stat label="P(bust)" value={pct(result.pBust)} />
        <Stat label="p10 / p50 / p90" value={`${gbp(result.p10)} / ${gbp(result.p50)} / ${gbp(result.p90)}`} className="sm:col-span-2" />
        <Stat label="Turnover" value={gbp(result.turnover)} />
        <Stat label="Minutes" value={Math.round(result.minutes)} />
        <Stat label="Deposit" value={gbp(rec.deposit)} />
        <Stat label="Slot" value={rec.slot ? `${rec.slot.name} (${pct(rec.slot.rtp)})` : '-'} className="sm:col-span-2" />
        <Stat label="Stake" value={gbp(rec.stake)} />
      </div>
      {rec.stopRules.length > 0 && (
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Stop rules</div>
          <ul className="list-disc pl-5 font-mono text-sm space-y-0.5">
            {rec.stopRules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Warnings</div>
          <ul className="list-disc pl-5 font-mono text-sm text-primary space-y-0.5">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {result.notes.length > 0 && (
        <ul className="font-mono text-xs text-muted-foreground space-y-0.5">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <p className="font-mono text-[11px] text-muted-foreground">
        {result.method === 'monte_carlo' ? 'Monte Carlo simulation' : 'Closed form'}
      </p>
    </div>
  )
}
