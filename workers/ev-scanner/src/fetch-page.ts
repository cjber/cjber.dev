const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

// A plain fetch shorter than this may be a JS shell, consent wall or bot challenge, so
// Browser Run is tried too and the longer text wins. Length never rejects a page.
const SHORT_TEXT = 1500
const MAX_SESSIONS = 10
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
  return text.length < SHORT_TEXT ? { text, problem: `only ${text.length} chars of text` } : { text }
}

/**
 * Visible text of a page rendered from Great Britain. Browser Run picks each session's egress
 * country, and operators serve other countries another market's offers, so a session that is not
 * in GB is discarded before it visits the operator.
 */
async function browserFetch(browser: BrowserRun, url: string): Promise<string> {
  // A #fragment names the offer's section so the maxChars cut starts at that element, not the page top.
  const fragment = decodeURIComponent(new URL(url).hash.slice(1))
  const code = `async ({ page }) => {
    const trace = await page.goto('https://www.cloudflare.com/cdn-cgi/trace', { timeout: 10000 })
    const country = (await trace.text()).match(/^loc=(.*)$/m)?.[1]
    if (country !== 'GB') return { country }
    const res = await page.goto(${JSON.stringify(url)}, { waitUntil: 'networkidle2', timeout: 25000 })
    if (res && !res.ok()) throw new Error('page returned HTTP ' + res.status())
    // Offers often render after the network goes quiet: read once the text has held for 3 s.
    let text = ''
    let changed = Date.now()
    const deadline = changed + 20000
    while (Date.now() < deadline && (!text || Date.now() - changed < 3000)) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      const next = await page.evaluate((id) => {
        const el = id ? document.getElementById(id) : null
        if (!el) return document.body?.innerText ?? ''
        const range = document.createRange()
        range.selectNodeContents(el)
        range.setEnd(document.body, document.body.childNodes.length)
        const selection = getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        const text = selection.toString()
        selection.removeAllRanges()
        return text
      }, ${JSON.stringify(fragment)})
      if (next !== text) {
        text = next
        changed = Date.now()
      }
    }
    return { country, text }
  }`
  const countries: string[] = []
  while (countries.length < MAX_SESSIONS) {
    const res = await browser.script(code, { library: 'puppeteer', timeout: 60000, keepAlive: 10000 })
    const session = res.headers.get('cf-browser-session-id')
    try {
      if (!res.ok) throw new Error(`browser HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
      const { result } = (await res.json()) as { result?: { country?: string; text?: string } }
      if (result?.country === 'GB') return normalise(result.text ?? '')
      countries.push(result?.country ?? 'unknown')
    } finally {
      if (session) await browser.closeSession(session).catch(() => undefined)
    }
  }
  throw new Error(`no GB browser session in ${MAX_SESSIONS} tries: ${countries.join(', ')}`)
}

export interface Page {
  text: string
  via: 'fetch' | 'browser'
}

/**
 * Text of a page, capped at maxChars. Plain fetch first unless the source needs a browser or the URL has a #id;
 * a failed or short plain fetch also tries Browser Run, and the longer text is kept.
 */
export async function fetchPage(browser: BrowserRun, url: string, useBrowser: boolean, maxChars: number): Promise<Page> {
  let plain: { text: string; problem?: string } = { text: '', problem: 'source needs a browser' }
  if (!useBrowser && !new URL(url).hash) {
    plain = await plainFetch(url).catch((e: unknown) => ({ text: '', problem: String(e) }))
    if (!plain.problem) return { text: plain.text.slice(0, maxChars), via: 'fetch' }
  }
  const text = await browserFetch(browser, url).catch((e: unknown) => {
    throw new Error(`${plain.problem}; ${e instanceof Error ? e.message : String(e)}`)
  })
  if (!text && !plain.text) throw new Error(`${plain.problem}; browser got no text`)
  return plain.text.length > text.length
    ? { text: plain.text.slice(0, maxChars), via: 'fetch' }
    : { text: text.slice(0, maxChars), via: 'browser' }
}
