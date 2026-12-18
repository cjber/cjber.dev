const GBP = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const gbp = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '-' : GBP.format(n))

export const pct = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? '-' : `${(p * 100).toFixed(1)}%`)

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '-'

export const evTone = (n: number | null | undefined) =>
  n == null ? 'text-muted-foreground' : n > 0 ? 'text-secondary' : n < 0 ? 'text-destructive' : ''
