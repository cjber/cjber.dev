import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { fetchPage } from '../src/fetch-page'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function browserResponse(result: unknown, session: string, status = 200): Response {
  return new Response(JSON.stringify({ success: true, result }), {
    status,
    headers: { 'content-type': 'application/json', 'cf-browser-session-id': session },
  })
}

function fakeBrowser(script: (code: string) => Promise<Response>) {
  const closed: string[] = []
  const browser = {
    script: (code: string) => script(code),
    closeSession: async (id: string) => {
      closed.push(id)
      return { status: 'closed' }
    },
  } as unknown as BrowserRun
  return { browser, closed }
}

test('a non-GB browser session is retried and the GB session is used', async () => {
  let calls = 0
  const { browser, closed } = fakeBrowser(async () => {
    calls++
    return calls === 1 ? browserResponse({ country: 'NL' }, 's1') : browserResponse({ country: 'GB', text: 'GB offers' }, 's2')
  })
  const page = await fetchPage(browser, 'https://www.example.test/promo', true, 1000)
  assert.deepEqual(page, { text: 'GB offers', via: 'browser' })
  assert.equal(calls, 2)
  assert.deepEqual(closed, ['s1', 's2'])
})

test('a page is never read from outside GB', async () => {
  const opened: string[] = []
  const { browser, closed } = fakeBrowser(async () => {
    opened.push(`s${opened.length}`)
    return browserResponse({ country: 'NL' }, opened[opened.length - 1])
  })
  await assert.rejects(fetchPage(browser, 'https://www.example.test/promo', true, 1000), /no GB browser session in 10 tries: NL/)
  assert.deepEqual(closed, opened)
})

test('a short plain page fails when the browser cannot confirm it', async () => {
  globalThis.fetch = async () => new Response('<p>Short offer</p>')
  const { browser } = fakeBrowser(async () => {
    throw new Error('browser down')
  })
  await assert.rejects(fetchPage(browser, 'https://www.example.test/promo', false, 1000), /only 11 chars of text; browser down/)
})

test('the longer of the plain and browser texts is kept', async () => {
  const plain = 'Plain offer text. '.repeat(2).trim()
  globalThis.fetch = async () => new Response(`<html><body><p>${plain}</p></body></html>`)

  const longer = 'Browser offer text with far more detail than the plain fetch returned.'
  const browserWins = fakeBrowser(async () => browserResponse({ country: 'GB', text: longer }, 's1'))
  const page = await fetchPage(browserWins.browser, 'https://www.example.test/promo', false, 1000)
  assert.equal(page.text, longer)
  assert.equal(page.via, 'browser')

  const plainWins = fakeBrowser(async () => browserResponse({ country: 'GB', text: 'tiny' }, 's2'))
  const kept = await fetchPage(plainWins.browser, 'https://www.example.test/promo', false, 1000)
  assert.equal(kept.text, plain)
  assert.equal(kept.via, 'fetch')
})

test('a URL with a #id is read in the browser from that element', async () => {
  globalThis.fetch = async () => {
    throw new Error('a plain fetch cannot start at an element')
  }
  let code = ''
  const { browser } = fakeBrowser(async (c) => {
    code = c
    return browserResponse({ country: 'GB', text: 'Welcome offer rules' }, 's1')
  })
  const page = await fetchPage(browser, 'https://www.example.test/terms#welcome', false, 1000)
  assert.deepEqual(page, { text: 'Welcome offer rules', via: 'browser' })
  assert.ok(code.includes('}, "welcome")'))
})

test('every browser session is closed even when the script fails', async () => {
  const { browser, closed } = fakeBrowser(
    async () =>
      new Response(JSON.stringify({ success: false, errors: [{ message: 'HTTP 403' }] }), {
        status: 422,
        headers: { 'cf-browser-session-id': 's-fail' },
      }),
  )
  await assert.rejects(fetchPage(browser, 'https://www.example.test/promo', true, 1000), /HTTP 403/)
  assert.deepEqual(closed, ['s-fail'])
})
