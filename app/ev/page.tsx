import type { Metadata } from 'next'
import { EvDashboard } from '@/components/ev/dashboard'

export const metadata: Metadata = {
  title: 'EV',
  robots: { index: false, follow: false, nocache: true },
  alternates: { canonical: null },
}

export default function EvPage() {
  return <EvDashboard />
}
