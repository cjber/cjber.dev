// GitHub's API returns 502s, drops connections and sometimes closes a 200
// before the body arrives, for minutes at a time. Retry those with a growing
// backoff (GitHub's guidance for 5xx) and throw the last failure once the
// delays run out.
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

// A successful response whose body is empty or cut short is a transient GitHub
// failure, not data: read the body inside the retry so it is fetched again.
// Other 4xx statuses are not retried and throw with the body for context.
export function githubJson<T>(
  url: string,
  init?: RequestInit,
  deps: Deps = {},
): Promise<{ data: T; headers: Headers }> {
  const { fetchImpl = fetch } = deps
  const exhausted = (reason: string) => () => {
    throw new Error(`${reason} for ${url}`)
  }
  return retrying<{ data: T; headers: Headers }>(
    url,
    async () => {
      const response = await fetchImpl(url, init)
      if (response.status >= 500) return { retry: `GitHub ${response.status}`, last: exhausted(`GitHub ${response.status}`) }
      if (!response.ok) throw new NonRetryable(`GitHub ${response.status} ${url}: ${await response.text()}`)
      const text = await response.text()
      if (text === '') return { retry: `GitHub ${response.status} with an empty body`, last: exhausted(`GitHub ${response.status} with an empty body`) }
      try {
        return { value: { data: JSON.parse(text) as T, headers: response.headers } }
      } catch {
        return { retry: `GitHub ${response.status} with a truncated body`, last: exhausted(`GitHub ${response.status} with a truncated body`) }
      }
    },
    deps,
  )
}
