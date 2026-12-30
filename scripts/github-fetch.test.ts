import assert from 'node:assert/strict'
import { test } from 'node:test'
import { githubJson, shrinkingPage, shrinkingPager } from './github-fetch'

const quiet = { sleep: async () => {} }
const respond = (status: number) => new Response(String(status), { status })

function sequence(...steps: Array<Response | Error>) {
  const calls: number[] = []
  const fetchImpl = (async () => {
    const step = steps[calls.length]
    calls.push(calls.length)
    if (step instanceof Error) throw step
    return step
  }) as typeof fetch
  return { fetchImpl, calls }
}

const ok = () => new Response('{"ok":true}', { status: 200 })

test('retries a 502 with a growing backoff until the API recovers', async () => {
  const { fetchImpl, calls } = sequence(respond(502), respond(502), ok())
  const slept: number[] = []
  const { data } = await githubJson('https://x', undefined, {
    fetchImpl,
    sleep: async (ms) => void slept.push(ms),
    delays: [1, 2, 3],
  })
  assert.deepEqual(data, { ok: true })
  assert.equal(calls.length, 3)
  assert.deepEqual(slept, [1, 2])
})

test('throws the last 5xx once the delays run out', async () => {
  const { fetchImpl, calls } = sequence(respond(502), respond(503), respond(502))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] }), /GitHub 502/)
  assert.equal(calls.length, 3)
})

test('retries a dropped connection and rethrows it after the last delay', async () => {
  const dropped = new Error('socket hang up')
  const recovered = sequence(dropped, ok())
  await githubJson('https://x', undefined, { ...quiet, fetchImpl: recovered.fetchImpl, delays: [1] })
  const bad = sequence(dropped, dropped)
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl: bad.fetchImpl, delays: [1] }), dropped)
})

test('githubJson retries a 200 with an empty body, as GitHub sent for the calendar query', async () => {
  const { fetchImpl, calls } = sequence(new Response('', { status: 200 }), new Response('{"a":1}', { status: 200 }))
  const { data } = await githubJson<{ a: number }>('https://x', undefined, { ...quiet, fetchImpl, delays: [1] })
  assert.deepEqual(data, { a: 1 })
  assert.equal(calls.length, 2)
})

test('githubJson retries a truncated body and a 5xx', async () => {
  const { fetchImpl, calls } = sequence(new Response('{"a":', { status: 200 }), respond(502), new Response('{"a":1}', { status: 200 }))
  const { data } = await githubJson<{ a: number }>('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] })
  assert.deepEqual(data, { a: 1 })
  assert.equal(calls.length, 3)
})

test('githubJson throws once the delays run out on an empty or truncated body', async () => {
  const empty = sequence(new Response('', { status: 200 }), new Response('', { status: 200 }))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl: empty.fetchImpl, delays: [1] }), /empty body for https:\/\/x/)
  assert.equal(empty.calls.length, 2)
  const cut = sequence(new Response('{"a":', { status: 200 }), new Response('{"a":', { status: 200 }))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl: cut.fetchImpl, delays: [1] }), /truncated body for https:\/\/x/)
})

const rateLimited = (status: number, headers: Record<string, string>) =>
  new Response('{"message":"API rate limit exceeded"}', { status, headers })
const graphqlLimited = (headers: Record<string, string>, error: Record<string, string> = { type: 'RATE_LIMITED' }) =>
  new Response(JSON.stringify({ errors: [{ ...error, message: 'API rate limit already exceeded for user ID 1.' }] }), {
    status: 200,
    headers,
  })

test('waits until x-ratelimit-reset on a GraphQL RATE_LIMITED 200, then retries', async () => {
  const { fetchImpl, calls } = sequence(graphqlLimited({ 'x-ratelimit-reset': '1100' }), ok())
  const slept: number[] = []
  const { data } = await githubJson('https://x', undefined, {
    fetchImpl,
    sleep: async (ms) => void slept.push(ms),
    now: () => 1_000_000,
    deadlineMs: 2_000_000,
  })
  assert.deepEqual(data, { ok: true })
  assert.equal(calls.length, 2)
  assert.deepEqual(slept, [101_000])
})

test('detects the observed GraphQL limit by type, code or the spent header, never by message', async () => {
  const observed = { type: 'RATE_LIMIT', code: 'graphql_rate_limit' }
  for (const [limited, headers] of [
    [graphqlLimited({ 'x-ratelimit-reset': '1100' }, observed), 'RATE_LIMIT'],
    [graphqlLimited({ 'x-ratelimit-reset': '1100' }, { code: 'graphql_rate_limit' }), 'code'],
    [graphqlLimited({ 'x-ratelimit-reset': '1100', 'x-ratelimit-remaining': '0' }, { type: 'OTHER' }), 'header'],
  ] as const) {
    const { fetchImpl, calls } = sequence(limited, ok())
    const slept: number[] = []
    await githubJson('https://x', undefined, { fetchImpl, sleep: async (ms) => void slept.push(ms), now: () => 1_000_000, deadlineMs: 2_000_000 })
    assert.equal(calls.length, 2, headers)
    assert.deepEqual(slept, [101_000], headers)
  }
})

test('a partial GraphQL result that used the last point is returned as data', async () => {
  const partial = new Response(JSON.stringify({ data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'gone' }] }), {
    status: 200,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1100' },
  })
  const { fetchImpl, calls } = sequence(partial)
  await githubJson('https://x', undefined, { ...quiet, fetchImpl, deadlineMs: null })
  assert.equal(calls.length, 1)
})

test('a GraphQL error whose message only mentions a rate limit is returned as data', async () => {
  const { fetchImpl, calls } = sequence(graphqlLimited({ 'x-ratelimit-remaining': '4000' }, { type: 'OTHER' }))
  const { data } = await githubJson('https://x', undefined, { ...quiet, fetchImpl, deadlineMs: null })
  assert.equal(calls.length, 1)
  assert.ok((data as { errors: unknown[] }).errors.length)
})

test('waits retry-after on a REST 403 or 429 with the limit spent', async () => {
  const { fetchImpl } = sequence(rateLimited(403, { 'x-ratelimit-remaining': '0', 'retry-after': '30' }), rateLimited(429, { 'retry-after': '5' }), ok())
  const slept: number[] = []
  await githubJson('https://x', undefined, { fetchImpl, sleep: async (ms) => void slept.push(ms), now: () => 0, deadlineMs: null })
  assert.deepEqual(slept, [31_000, 6_000])
})

test('fails fast when the reset is past the deadline', async () => {
  const { fetchImpl, calls } = sequence(rateLimited(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '4000' }))
  const slept: number[] = []
  await assert.rejects(
    githubJson('https://x', undefined, { fetchImpl, sleep: async (ms) => void slept.push(ms), now: () => 1_000_000, deadlineMs: 1_500_000 }),
    /past the job deadline/,
  )
  assert.equal(calls.length, 1)
  assert.deepEqual(slept, [])
})

test('a 403 without a spent limit is not a rate limit', async () => {
  const { fetchImpl, calls } = sequence(rateLimited(403, { 'x-ratelimit-remaining': '12' }))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl, deadlineMs: null }), /GitHub 403/)
  assert.equal(calls.length, 1)
})

test('githubJson does not retry a 4xx', async () => {
  const { fetchImpl, calls } = sequence(respond(401))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] }), /GitHub 401/)
  assert.equal(calls.length, 1)
})

test('halves a history page that GitHub answers with 502 until it fits', async () => {
  const sizes: number[] = []
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    const size = Number(init?.body)
    sizes.push(size)
    return size > 25 ? respond(502) : ok()
  }) as typeof fetch
  const result = await shrinkingPage(100, (size, gatewayRetries) =>
    githubJson('https://x', { body: String(size) }, { ...quiet, fetchImpl, delays: [1, 1, 1], gatewayRetries }),
  )
  assert.equal(result.size, 25)
  assert.deepEqual(sizes, [100, 100, 50, 50, 25])
})

test('a limit on gateway retries leaves other failures every delay', async () => {
  const statuses = [503, 503, 503, 200]
  const fetchImpl = (async () => {
    const status = statuses.shift()!
    return status === 200 ? ok() : respond(status)
  }) as typeof fetch
  await githubJson('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1, 1], gatewayRetries: 1 })
  assert.deepEqual(statuses, [])
})

test('gives up on a 502 at one item a page, and does not shrink for other errors', async () => {
  const sizes: number[] = []
  const fail = (message: string) => async (size: number) => {
    sizes.push(size)
    throw new Error(message)
  }
  await assert.rejects(shrinkingPage(4, fail('GitHub 502 for https://x')), /GitHub 502/)
  assert.deepEqual(sizes, [4, 2, 1])
  sizes.length = 0
  await assert.rejects(shrinkingPage(4, fail('GraphQL errors: nope')), /nope/)
  assert.deepEqual(sizes, [4])
})

test('a pager grows back after a passing 502 and asks less often for a size that stays too slow', async () => {
  let limit = 100
  const asked: number[] = []
  const load = async (size: number) => {
    asked.push(size)
    if (size > limit) throw new Error('GitHub 502 for https://x')
  }
  const page = shrinkingPager(100)
  limit = 50
  await page(load)
  limit = 100
  for (let i = 0; i < 5; i++) await page(load)
  assert.deepEqual(asked, [100, 50, 60, 70, 80, 90, 100])

  const slow = shrinkingPager(100)
  limit = 10
  asked.length = 0
  for (let i = 0; i < 100; i++) await slow(load)
  assert.ok(asked.length < 140, `${asked.length} requests for 100 pages`)
})
