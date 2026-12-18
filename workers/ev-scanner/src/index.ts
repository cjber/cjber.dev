import { runScan } from './scan'

type ScanEnv = Env & { SCAN_TOKEN?: string }

const notFound = () => new Response('Not found', { status: 404 })

async function digest(s: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
}

async function authorised(req: Request, token: string | undefined): Promise<boolean> {
  const given = req.headers.get('authorization')?.replace(/^Bearer /, '')
  if (!token || !given) return false
  return crypto.subtle.timingSafeEqual(await digest(given), await digest(token))
}

export default {
  // POST /run scans every source, or only those named in ?source=; anything else, including an
  // unauthorised /run, is a 404 so the endpoint is not discoverable.
  async fetch(req: Request, env: ScanEnv): Promise<Response> {
    const url = new URL(req.url)
    if (req.method !== 'POST' || url.pathname !== '/run' || !(await authorised(req, env.SCAN_TOKEN))) return notFound()
    return Response.json(await runScan(env, url.searchParams.getAll('source')))
  },

  // Placement only applies to fetch handlers, so the cron calls this Worker's own /run to
  // scan from a UK location.
  async scheduled(_controller: ScheduledController, env: ScanEnv): Promise<void> {
    if (!env.SCAN_TOKEN) throw new Error('SCAN_TOKEN is not set')
    const res = await env.SELF.fetch('https://ev-scanner/run', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.SCAN_TOKEN}` },
    })
    if (!res.ok) throw new Error(`scan failed: HTTP ${res.status}`)
  },
} satisfies ExportedHandler<ScanEnv>
