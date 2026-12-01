import assert from 'node:assert/strict'
import { test } from 'node:test'
import { githubFetch, githubJson } from './github-fetch'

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

test('retries a 502 until the API recovers', async () => {
  const { fetchImpl, calls } = sequence(respond(502), respond(502), respond(200))
  const slept: number[] = []
  const res = await githubFetch('https://x', undefined, {
    fetchImpl,
    sleep: async (ms) => void slept.push(ms),
    delays: [1, 2, 3],
  })
  assert.equal(res.status, 200)
  assert.equal(calls.length, 3)
  assert.deepEqual(slept, [1, 2])
})

test('returns the last 5xx once the delays run out', async () => {
  const { fetchImpl, calls } = sequence(respond(502), respond(503), respond(502))
  const res = await githubFetch('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] })
  assert.equal(res.status, 502)
  assert.equal(calls.length, 3)
})

test('retries a dropped connection and rethrows it after the last delay', async () => {
  const dropped = new Error('socket hang up')
  const ok = sequence(dropped, respond(200))
  assert.equal((await githubFetch('https://x', undefined, { ...quiet, fetchImpl: ok.fetchImpl, delays: [1] })).status, 200)
  const bad = sequence(dropped, dropped)
  await assert.rejects(githubFetch('https://x', undefined, { ...quiet, fetchImpl: bad.fetchImpl, delays: [1] }), dropped)
})

test('does not retry a 4xx', async () => {
  const { fetchImpl, calls } = sequence(respond(404))
  const res = await githubFetch('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] })
  assert.equal(res.status, 404)
  assert.equal(calls.length, 1)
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

test('githubJson throws once the delays run out on an empty body', async () => {
  const { fetchImpl, calls } = sequence(new Response('', { status: 200 }), new Response('', { status: 200 }))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl, delays: [1] }), /empty body/)
  assert.equal(calls.length, 2)
})

test('githubJson does not retry a 4xx', async () => {
  const { fetchImpl, calls } = sequence(respond(401))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] }), /GitHub 401/)
  assert.equal(calls.length, 1)
})
