const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

// A promotions page that returns less readable text than this is a JS shell, a consent
// wall or a bot challenge: real promotion pages checked for the source list all exceed it.
const MIN_TEXT = 1500
const FETCH_TIMEOUT_MS = 30000
// Far above any real promotions page; stops a runaway or endless body exhausting memory.
const MAX_HTML_BYTES = 5_000_000

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', pound: '£', euro: '€',
  ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Readable text of an HTML page: one block element per line, whitespace collapsed. */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/ul|\/ol|\/table|\/header|\/footer)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  return normalise(decodeEntities(body))
}

export function normalise(text: string): string {
  return text
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u00a0\t\f\v ]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
}

/** The response body as text, reading at most maxBytes; the fetch signal bounds the time. */
export async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  try {
    while (bytes < maxBytes) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value.subarray(0, maxBytes - bytes)
      bytes += chunk.byteLength
      text += decoder.decode(chunk, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return text + decoder.decode()
}

async function plainFetch(url: string): Promise<{ text: string; problem?: string }> {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, 'accept-language': 'en-GB,en;q=0.9', accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) return { text: '', problem: `HTTP ${res.status}` }
  const text = htmlToText(await readCapped(res, MAX_HTML_BYTES))
  return text.length < MIN_TEXT ? { text, problem: `only ${text.length} chars of text` } : { text }
}

async function browserFetch(browser: BrowserRun, url: string): Promise<string> {
  const code = `async ({ page }) => {
    await page.goto(${JSON.stringify(url)}, { waitUntil: 'networkidle2', timeout: 45000 })
    return await page.evaluate(() => document.body.innerText)
  }`
  const res = await browser.script(code, { library: 'puppeteer', timeout: 60000, keepAlive: 10000 })
  const session = res.headers.get('cf-browser-session-id')
  try {
    if (!res.ok) throw new Error(`browser HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const body = (await res.json()) as { success?: boolean; result?: unknown }
    if (!body.success || typeof body.result !== 'string') throw new Error('browser script returned no text')
    return normalise(body.result)
  } finally {
    if (session) await browser.closeSession(session).catch(() => undefined)
  }
}

export interface Page {
  text: string
  via: 'fetch' | 'browser'
}

/**
 * Text of a page, capped at maxChars. Plain fetch first unless the source needs a browser;
 * a failed or near-empty plain fetch falls back to Browser Run.
 */
export async function fetchPage(browser: BrowserRun, url: string, useBrowser: boolean, maxChars: number): Promise<Page> {
  let problem = 'source needs a browser'
  if (!useBrowser) {
    const plain = await plainFetch(url).catch((e: unknown) => ({ text: '', problem: String(e) }))
    if (!plain.problem) return { text: plain.text.slice(0, maxChars), via: 'fetch' }
    problem = plain.problem
  }
  const text = await browserFetch(browser, url).catch((e: unknown) => {
    throw new Error(`${problem}; ${e instanceof Error ? e.message : String(e)}`)
  })
  if (text.length < MIN_TEXT) throw new Error(`${problem}; browser got only ${text.length} chars of text`)
  return { text: text.slice(0, maxChars), via: 'browser' }
}
