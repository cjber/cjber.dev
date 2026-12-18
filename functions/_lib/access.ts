// Verifies the Cloudflare Access JWT on every /api/ev request. Access already gates
// the route at the edge; this check keeps the API closed if that policy is ever
// removed or misconfigured, so anything unexpected is a rejection.

export interface AccessEnv {
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
}

export const ALLOWED_EMAIL = 'cjberragan@gmail.com'

export type AccessResult =
  | { ok: true; email: string }
  | { ok: false; status: 401 | 403 | 503; error: string }

export interface AccessDeps {
  fetchImpl?: typeof fetch
  now?: () => number
}

const KEY_TTL_MS = 60 * 60 * 1000
// An unknown kid forces a refetch (Access rotates keys), but at most this often so
// forged tokens cannot make every request hit the certs endpoint.
const REFETCH_MIN_MS = 60 * 1000

interface KeySet {
  fetchedAt: number
  keys: Map<string, CryptoKey>
}

const keyCache = new Map<string, KeySet>()

const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const

function base64UrlDecode(part: string): Uint8Array<ArrayBuffer> {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(base64UrlDecode(part)))
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function readToken(request: Request): string | null {
  const header = request.headers.get('Cf-Access-Jwt-Assertion')
  if (header) return header.trim()
  const cookie = request.headers.get('Cookie')
  if (!cookie) return null
  for (const pair of cookie.split(';')) {
    const eq = pair.indexOf('=')
    if (eq > 0 && pair.slice(0, eq).trim() === 'CF_Authorization') return pair.slice(eq + 1).trim()
  }
  return null
}

async function fetchKeys(certsUrl: string, fetchImpl: typeof fetch, now: number): Promise<KeySet> {
  const res = await fetchImpl(certsUrl)
  if (!res.ok) throw new Error(`Access certs returned ${res.status}`)
  const body = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> }
  const keys = new Map<string, CryptoKey>()
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'RSA' || !jwk.kid) continue
    keys.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, RS256, false, ['verify']))
  }
  const set = { fetchedAt: now, keys }
  keyCache.set(certsUrl, set)
  return set
}

async function keyFor(certsUrl: string, kid: string, fetchImpl: typeof fetch, now: number): Promise<CryptoKey | null> {
  let set = keyCache.get(certsUrl)
  if (!set || now - set.fetchedAt > KEY_TTL_MS) set = await fetchKeys(certsUrl, fetchImpl, now)
  else if (!set.keys.has(kid) && now - set.fetchedAt > REFETCH_MIN_MS) set = await fetchKeys(certsUrl, fetchImpl, now)
  return set.keys.get(kid) ?? null
}

export async function verifyAccess(request: Request, env: AccessEnv, deps: AccessDeps = {}): Promise<AccessResult> {
  const domain = (env.ACCESS_TEAM_DOMAIN ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  const aud = (env.ACCESS_AUD ?? '').trim()
  if (!domain || !aud) return { ok: false, status: 503, error: 'Access is not configured' }

  const token = readToken(request)
  if (!token) return { ok: false, status: 401, error: 'missing Access token' }
  const parts = token.split('.')
  if (parts.length !== 3) return { ok: false, status: 401, error: 'malformed token' }
  const [headerPart, payloadPart, sigPart] = parts
  const header = decodeJson(headerPart)
  const payload = decodeJson(payloadPart)
  if (!header || !payload) return { ok: false, status: 401, error: 'malformed token' }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return { ok: false, status: 401, error: 'unsupported token algorithm' }

  const nowMs = (deps.now ?? Date.now)()
  let key: CryptoKey | null
  try {
    key = await keyFor(`https://${domain}/cdn-cgi/access/certs`, header.kid, deps.fetchImpl ?? fetch, nowMs)
  } catch {
    return { ok: false, status: 503, error: 'could not load Access keys' }
  }
  if (!key) return { ok: false, status: 401, error: 'unknown signing key' }

  let signature: Uint8Array<ArrayBuffer>
  try {
    signature = base64UrlDecode(sigPart)
  } catch {
    return { ok: false, status: 401, error: 'malformed token' }
  }
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  if (!(await crypto.subtle.verify(RS256, key, signature, signed))) return { ok: false, status: 401, error: 'bad signature' }

  const nowS = nowMs / 1000
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (!audiences.includes(aud)) return { ok: false, status: 401, error: 'wrong audience' }
  if (payload.iss !== `https://${domain}`) return { ok: false, status: 401, error: 'wrong issuer' }
  if (typeof payload.exp !== 'number' || payload.exp <= nowS) return { ok: false, status: 401, error: 'token expired' }
  if (typeof payload.nbf === 'number' && payload.nbf > nowS) return { ok: false, status: 401, error: 'token not yet valid' }
  if (typeof payload.email !== 'string' || payload.email.toLowerCase() !== ALLOWED_EMAIL) {
    return { ok: false, status: 403, error: 'not allowed' }
  }
  return { ok: true, email: payload.email }
}
