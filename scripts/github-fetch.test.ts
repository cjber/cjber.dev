import assert from 'node:assert/strict'
import { test } from 'node:test'
import { githubJson } from './github-fetch'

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

test('githubJson does not retry a 4xx', async () => {
  const { fetchImpl, calls } = sequence(respond(401))
  await assert.rejects(githubJson('https://x', undefined, { ...quiet, fetchImpl, delays: [1, 1] }), /GitHub 401/)
  assert.equal(calls.length, 1)
})
