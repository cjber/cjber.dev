// GitHub's API returns 502s, drops connections and sometimes closes a 200
// before the body arrives, for minutes at a time. Retry those with a growing
// backoff (GitHub's guidance for 5xx) and throw the last failure once the
// delays run out.
//
// A spent rate limit is different: the token's buckets are shared with every
// other client of the account, so exhaustion is normal, and retrying on a
// backoff cannot help. Wait until the reset GitHub reports, or fail at once
// when that reset is past the job's deadline. Primary limits reset within the
// hour, so the refresh workflow's deadline is set past one hour.
export const RETRY_DELAYS_MS = [5_000, 15_000, 45_000, 90_000, 180_000]

class NonRetryable extends Error {}

class RateLimited extends NonRetryable {
  constructor(
    message: string,
    readonly waitMs: number | null,
  ) {
    super(message)
  }
}

type Deps = {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  delays?: readonly number[]
  // How many times a 502 or 504 is retried before it is thrown, for a caller
  // that can ask for less instead. Other failures keep every delay.
  gatewayRetries?: number
  now?: () => number
  // Epoch ms after which waiting for a reset is pointless. Defaults to
  // FETCH_DEADLINE_EPOCH (seconds), which the refresh workflow sets so the
  // fetch ends inside the job's timeout-minutes. Unset means wait as long as
  // GitHub says.
  deadlineMs?: number | null
}

function envDeadlineMs(): number | null {
  const seconds = Number(process.env.FETCH_DEADLINE_EPOCH)
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
}

// How long until the bucket GitHub reports as spent refills: retry-after
// (secondary limits) wins, else x-ratelimit-reset (epoch seconds). The extra
// second covers clock skew. null when GitHub reported neither.
function resetWaitMs(headers: Headers, now: number): number | null {
  const retryAfter = Number(headers.get('retry-after'))
  if (headers.get('retry-after') && Number.isFinite(retryAfter)) return retryAfter * 1000 + 1000
  const reset = Number(headers.get('x-ratelimit-reset'))
  if (headers.get('x-ratelimit-reset') && Number.isFinite(reset)) return Math.max(0, reset * 1000 - now) + 1000
  return null
}

const isRateLimitStatus = (response: Response) =>
  (response.status === 403 || response.status === 429) &&
  (response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0')

// GraphQL reports a spent limit as a 200 whose errors carry type RATE_LIMITED
// or RATE_LIMIT, or code graphql_rate_limit; the response also has
// x-ratelimit-remaining: 0, which marks errors in a response with no data as
// the limit (a partial result that used the last point is not one).
function graphqlRateLimited(body: unknown, headers: Headers): boolean {
  const { errors, data } = (body ?? {}) as { errors?: unknown; data?: unknown }
  if (!Array.isArray(errors) || errors.length === 0) return false
  if (headers.get('x-ratelimit-remaining') === '0' && data == null) return true
  return errors.some(
    (e: { type?: string; code?: string } | null) => e?.type === 'RATE_LIMITED' || e?.type === 'RATE_LIMIT' || e?.code === 'graphql_rate_limit',
  )
}

// One attempt resolves to a value, or to a reason to try again. A thrown error
// is retried too (dropped connection, body cut off mid-read) until the delays
// run out, then rethrown.
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function retrying<T>(
  url: string,
  attemptOnce: () => Promise<{ value: T } | { retry: string; last: () => T }>,
  { sleep = defaultSleep, delays = RETRY_DELAYS_MS }: Deps,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const delay = delays[attempt]
    try {
      const outcome = await attemptOnce()
      if ('value' in outcome) return outcome.value
      if (delay === undefined) return outcome.last()
      console.warn(`${outcome.retry} for ${url}, retrying in ${delay / 1000}s`)
    } catch (error) {
      if (error instanceof NonRetryable || delay === undefined) throw error
      console.warn(`${String(error)} for ${url}, retrying in ${delay / 1000}s`)
    }
    await sleep(delay)
  }
}

// A successful response whose body is empty or cut short is a transient GitHub
// failure, not data: read the body inside the retry so it is fetched again.
// Other 4xx statuses are not retried and throw with the body for context.
export async function githubJson<T>(
  url: string,
  init?: RequestInit,
  deps: Deps = {},
): Promise<{ data: T; headers: Headers }> {
  const { now = Date.now, sleep = defaultSleep, deadlineMs = envDeadlineMs() } = deps
  for (;;) {
    try {
      return await fetchOnce<T>(url, init, deps)
    } catch (error) {
      if (!(error instanceof RateLimited)) throw error
      if (error.waitMs === null) throw new Error(`${error.message}; GitHub sent no reset time`)
      if (deadlineMs !== null && now() + error.waitMs > deadlineMs) {
        throw new Error(
          `${error.message}; the limit resets in ${Math.ceil(error.waitMs / 1000)}s, past the job deadline, so not waiting`,
        )
      }
      console.warn(`${error.message}, waiting ${Math.ceil(error.waitMs / 1000)}s for the reset`)
      await sleep(error.waitMs)
    }
  }
}

function fetchOnce<T>(
  url: string,
  init: RequestInit | undefined,
  deps: Deps,
): Promise<{ data: T; headers: Headers }> {
  const { fetchImpl = fetch, now = Date.now, gatewayRetries = Infinity } = deps
  let gatewayFailures = 0
  const exhausted = (reason: string) => () => {
    throw new Error(`${reason} for ${url}`)
  }
  return retrying<{ data: T; headers: Headers }>(
    url,
    async () => {
      const response = await fetchImpl(url, init)
      if (isRateLimitStatus(response)) {
        throw new RateLimited(`GitHub rate limit (${response.status}) for ${url}`, resetWaitMs(response.headers, now()))
      }
      if ((response.status === 502 || response.status === 504) && gatewayFailures++ >= gatewayRetries) {
        throw new NonRetryable(`GitHub ${response.status} for ${url}`)
      }
      if (response.status >= 500) return { retry: `GitHub ${response.status}`, last: exhausted(`GitHub ${response.status}`) }
      if (!response.ok) throw new NonRetryable(`GitHub ${response.status} ${url}: ${await response.text()}`)
      const text = await response.text()
      if (text === '') return { retry: `GitHub ${response.status} with an empty body`, last: exhausted(`GitHub ${response.status} with an empty body`) }
      let data: T
      try {
        data = JSON.parse(text) as T
      } catch {
        return { retry: `GitHub ${response.status} with a truncated body`, last: exhausted(`GitHub ${response.status} with a truncated body`) }
      }
      if (graphqlRateLimited(data, response.headers)) {
        throw new RateLimited(`GitHub GraphQL rate limit for ${url}`, resetWaitMs(response.headers, now()))
      }
      return { value: { data, headers: response.headers } }
    },
    deps,
  )
}

// GitHub ends a GraphQL query that runs for about 10 seconds with a 502, and a
// page of commit history with diff sizes can take that long. Asking again for
// the same page fails the same way, so halve the page until it fits. `load` is
// allowed one gateway retry while the page can still shrink, and every retry at
// one item, where a 502 can no longer be the page's size.
export async function shrinkingPage<T>(
  size: number,
  load: (size: number, gatewayRetries: number) => Promise<T>,
): Promise<{ page: T; size: number }> {
  for (;;) {
    try {
      return { page: await load(size, size > 1 ? 1 : Infinity), size }
    } catch (error) {
      if (size <= 1 || !/^GitHub 50[24] for /.test((error as Error).message)) throw error
      size = Math.ceil(size / 2)
      console.warn(`${(error as Error).message}, retrying with ${size} a page`)
    }
  }
}

// Pages through one list with shrinkingPage. After a shrink the size grows back
// in steps, because most 502s pass and a page left small spends the rate limit on
// many more requests. Each further shrink asks for one more successful page
// before the next step, so a list that really is too slow at the larger size is
// not asked for it again and again.
export function shrinkingPager(max: number) {
  let size = max
  let shrinks = 0
  let successes = 0
  return async <T>(load: (size: number, gatewayRetries: number) => Promise<T>): Promise<T> => {
    const next = await shrinkingPage(size, load)
    if (next.size < size) {
      shrinks++
      successes = 0
    }
    size = next.size
    if (++successes >= shrinks) {
      size = Math.min(max, size + 10)
      successes = 0
    }
    return next.page
  }
}
