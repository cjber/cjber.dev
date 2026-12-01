// GitHub's API returns 502s, drops connections and sometimes closes a 200
// before the body arrives, for minutes at a time. Retry those with a growing
// backoff (GitHub's guidance for 5xx), and pass every other response, or the
// last failure once the delays run out, back so the caller decides what an
// error means.
export const RETRY_DELAYS_MS = [5_000, 15_000, 45_000, 90_000, 180_000]

class NonRetryable extends Error {}

type Deps = {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  delays?: readonly number[]
}

// One attempt resolves to a value, or to a reason to try again. A thrown error
// is retried too (dropped connection, body cut off mid-read) until the delays
// run out, then rethrown.
async function retrying<T>(
  url: string,
  attemptOnce: () => Promise<{ value: T } | { retry: string; last: () => T }>,
  { sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), delays = RETRY_DELAYS_MS }: Deps,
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

export function githubFetch(url: string, init?: RequestInit, deps: Deps = {}): Promise<Response> {
  const { fetchImpl = fetch } = deps
  return retrying<Response>(
    url,
    async () => {
      const response = await fetchImpl(url, init)
      return response.status < 500 ? { value: response } : { retry: `GitHub ${response.status}`, last: () => response }
    },
    deps,
  )
}

// A successful response whose body is empty or cut short is a transient GitHub
// failure, not data: read the body inside the retry so it is fetched again.
// Non-5xx error statuses are not retried and throw with the body for context.
export function githubJson<T>(
  url: string,
  init?: RequestInit,
  deps: Deps = {},
): Promise<{ data: T; headers: Headers }> {
  const { fetchImpl = fetch } = deps
  return retrying<{ data: T; headers: Headers }>(
    url,
    async () => {
      const response = await fetchImpl(url, init)
      const text = await response.text()
      if (response.status >= 500) {
        return {
          retry: `GitHub ${response.status}`,
          last: () => {
            throw new Error(`GitHub ${response.status} ${url}: ${text}`)
          },
        }
      }
      if (!response.ok) throw new NonRetryable(`GitHub ${response.status} ${url}: ${text}`)
      if (text === '') return { retry: `GitHub ${response.status} with an empty body`, last: () => { throw new Error(`GitHub ${response.status} ${url}: empty body`) } }
      return { value: { data: JSON.parse(text) as T, headers: response.headers } }
    },
    deps,
  )
}
