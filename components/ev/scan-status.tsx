import type { ScanRow } from '@/functions/_lib/api'
import { when } from './format'
import { Stat } from './ui'

const duration = (s: ScanRow) =>
  s.finishedAt ? `${Math.round((Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 1000)}s` : 'running'

export function ScanStatus({ scans }: { scans: ScanRow[] }) {
  const last = scans[0]
  if (!last) return <p className="font-mono text-sm text-muted-foreground">No scans yet.</p>
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl border border-border bg-card p-4">
        <Stat label="Last scan" value={when(last.startedAt)} />
        <Stat label="Duration" value={duration(last)} />
        <Stat label="Sources" value={last.sources} />
        <Stat label="Offers" value={last.offers} />
      </div>
      {last.errors.length > 0 && (
        <ul className="font-mono text-sm space-y-1">
          {last.errors.map((e, i) => (
            <li key={i}>
              <span className="text-destructive">{e.source}</span>
              <span className="text-muted-foreground">: {e.error}</span>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="cursor-pointer font-mono text-xs text-muted-foreground hover:text-primary">Last {scans.length} scans</summary>
        <table className="mt-2 w-full font-mono text-xs">
          <tbody className="divide-y divide-border/40">
            {scans.map((s) => (
              <tr key={s.id}>
                <td className="py-1 pr-3">{when(s.startedAt)}</td>
                <td className="py-1 pr-3 text-muted-foreground">{duration(s)}</td>
                <td className="py-1 pr-3">{s.sources} sources</td>
                <td className="py-1 pr-3">{s.offers} offers</td>
                <td className={`py-1 ${s.errors.length ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {s.errors.length} error{s.errors.length === 1 ? '' : 's'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
