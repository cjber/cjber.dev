import type React from 'react'
import { cn } from '@/lib/utils'

export const inputClass =
  'w-full bg-card border border-border rounded-md px-2 py-1 font-mono text-sm text-foreground focus:outline-none focus:border-primary'

export function Button({ className, ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={cn(
        'font-mono text-xs border border-border rounded-md px-2 py-1 text-muted-foreground hover:text-primary hover:border-primary transition-colors disabled:opacity-50 disabled:pointer-events-none',
        className,
      )}
      {...props}
    />
  )
}

export function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-12">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block font-mono text-[11px] uppercase tracking-wider text-muted-foreground', className)}>
      <span className="block mb-1">{label}</span>
      {children}
    </label>
  )
}

export function Stat({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div>
      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={cn('font-mono text-sm', className)}>{value}</div>
    </div>
  )
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? <p className="font-mono text-sm text-destructive">{error}</p> : null
}
