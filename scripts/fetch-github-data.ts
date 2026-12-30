import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { githubJson, shrinkingPage } from './github-fetch'
import { config as loadEnv } from 'dotenv'

loadEnv({ path: '.env.local' })
loadEnv()

const USERNAME = process.env.GITHUB_USERNAME ?? 'cjber'
const TOKEN = process.env.GITHUB_TOKEN
// Commit emails no longer linked to the GitHub account. GitHub only credits a
// commit to a user through a linked email, so the account-id filter alone
// misses everything authored under these.
const UNLINKED_AUTHOR_EMAILS = ['cillian@thirdweb.com']
const OUT_PATH = resolve(process.cwd(), 'lib/github-data.json')
const PINNED_REPOS: Array<{ owner: string; name: string }> = [
  { owner: 'thirdweb-dev', name: 'nebula' },
  { owner: 'thirdweb-dev', name: 'nebula-web' },
  { owner: 'thirdweb-dev', name: 'js' },
  { owner: 'thirdweb-dev', name: 'engine' },
  { owner: 'cjber', name: 'cjber.dev' },
]

if (!TOKEN) {
  // Never overwrite the committed snapshot with an empty one: fail loudly instead.
  console.error('[fetch-github-data] GITHUB_TOKEN not set')
  process.exit(1)
}

type WeekStats = {
  date: string
  weekTimestamp: number
  additions: number
  deletions: number
  net: number
} & Record<string, string | number>

type CalendarDay = { date: string; count: number; level: 0 | 1 | 2 | 3 | 4 }
type CalendarWeek = { firstDay: string; days: CalendarDay[] }

type Snapshot = {
  generatedAt: string
  weeks: WeekStats[]
  repoNames: string[]
  totalAdditions: number
  totalDeletions: number
  totalNet: number
  calendar: { weeks: CalendarWeek[]; totalContributions: number }
}

function writeSnapshot(snapshot: Snapshot) {
  if (!existsSync(dirname(OUT_PATH))) mkdirSync(dirname(OUT_PATH), { recursive: true })
  writeFileSync(OUT_PATH, JSON.stringify(snapshot, null, 2) + '\n')
  console.log(`[fetch-github-data] wrote ${OUT_PATH} (${snapshot.weeks.length} weeks, ${snapshot.repoNames.length} repos)`)
}

const baseHeaders = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'cjber.dev-build',
}

async function ghPaginate<T>(url: string): Promise<T[]> {
  const out: T[] = []
  let next: string | null = url
  while (next) {
    const res: { data: T[]; headers: Headers } = await githubJson<T[]>(next, { headers: baseHeaders })
    out.push(...res.data)
    const link: string | null = res.headers.get('link')
    next = link ? parseNext(link) : null
  }
  return out
}

function parseNext(link: string): string | null {
  for (const part of link.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/)
    if (match) return match[1]
  }
  return null
}

async function graphql<T>(query: string, variables: Record<string, unknown>, gatewayRetries?: number): Promise<T> {
  const { data: json } = await githubJson<{ data?: T; errors?: Array<{ message: string }> }>('https://api.github.com/graphql', {
    method: 'POST',
    headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  }, { gatewayRetries })
  if (json.errors?.length) throw new Error(`GraphQL errors: ${json.errors.map((e) => e.message).join('; ')}`)
  return json.data as T
}

const HISTORY_QUERY = `
  query($owner: String!, $name: String!, $author: CommitAuthor!, $since: GitTimestamp!, $first: Int!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      defaultBranchRef {
        target {
          ... on Commit {
            history(first: $first, author: $author, since: $since, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes { oid committedDate additions deletions parents { totalCount } }
            }
          }
        }
      }
    }
  }
`

type CommitAuthor = { id: string } | { emails: string[] }

type Commit = {
  oid: string
  committedDate: string
  additions: number
  deletions: number
  parents: { totalCount: number }
}

async function fetchAuthoredCommits(
  owner: string,
  name: string,
  author: CommitAuthor,
  sinceIso: string,
): Promise<Commit[] | null> {
  try {
    type HistoryResp = {
      repository: {
        defaultBranchRef: {
          target: {
            history: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Commit[] }
          } | null
        } | null
      } | null
    }
    const all: Commit[] = []
    let cursor: string | null = null
    let size = 100
    while (true) {
      const next: { page: HistoryResp; size: number } = await shrinkingPage(size, (first, gatewayRetries) =>
        graphql<HistoryResp>(HISTORY_QUERY, { owner, name, author, since: sinceIso, first, cursor }, gatewayRetries),
      )
      // Grow back after a success: most 502s pass, and a page left small spends
      // the rate limit on many more requests.
      size = Math.min(100, next.size + 10)
      const data = next.page
      const history = data.repository?.defaultBranchRef?.target?.history
      if (!history) return all
      all.push(...history.nodes)
      if (!history.pageInfo.hasNextPage) return all
      cursor = history.pageInfo.endCursor
      if (all.length >= 10_100) {
        console.warn(`[stats] ${owner}/${name} pagination > 10k commits — stopping`)
        return all.slice(0, 10_100)
      }
    }
  } catch (err) {
    // A deleted or renamed repo is expected churn in the listing; skip it. Any
    // other failure would commit a snapshot missing that repo's lines, so abort.
    const message = (err as Error).message
    if (!message.includes('Could not resolve to a Repository')) throw err
    console.warn(`[stats] ${owner}/${name} skipped: ${message}`)
    return null
  }
}

function weekStartUtc(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dow = d.getUTCDay() // 0 Sun .. 6 Sat
  // GitHub stats endpoint used Sundays as week start; match that for parity.
  d.setUTCDate(d.getUTCDate() - dow)
  return Math.floor(d.getTime() / 1000)
}

type ListRepo = { owner: { login: string }; name: string; pushed_at: string | null; fork: boolean }

async function discoverRepos(): Promise<Array<{ owner: string; name: string }>> {
  const repos = await ghPaginate<ListRepo>(
    'https://api.github.com/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member',
  )
  const seen = new Set<string>()
  const out: Array<{ owner: string; name: string }> = []
  for (const repo of [...PINNED_REPOS, ...repos.map((r) => ({ owner: r.owner.login, name: r.name }))]) {
    const key = `${repo.owner}/${repo.name}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(repo)
  }
  console.log(`[discover] ${out.length} candidates (no recency filter)`)
  return out
}

async function fetchLocStats() {
  const repos = await discoverRepos()

  const userIdData = await graphql<{ user: { id: string } }>(
    'query($login: String!) { user(login: $login) { id } }',
    { login: USERNAME },
  )
  const userId = userIdData.user.id
  // All-time: GitHub launched in 2008, so this covers every authored commit.
  const sinceIso = '2008-01-01T00:00:00Z'

  const totals = new Map<number, { additions: number; deletions: number }>()
  const perRepo = new Map<string, Map<number, { additions: number; deletions: number }>>()
  const seenOids = new Set<string>()
  let withData = 0
  let grandAdditions = 0
  let grandDeletions = 0

  const ingest = (repoName: string, commits: Commit[]) => {
    let touched = false
    for (const c of commits) {
      if (c.additions === 0 && c.deletions === 0) continue
      // A merge commit's diff repeats the changes of the commits it merges, so
      // counting it double-counts the whole branch.
      if (c.parents.totalCount > 1) continue
      // The same commit can appear in both a repo and a fork of it (shared
      // history). Count each unique commit once, no matter how many repos surface it.
      if (seenOids.has(c.oid)) continue
      seenOids.add(c.oid)
      touched = true
      grandAdditions += c.additions
      grandDeletions += c.deletions
      const w = weekStartUtc(new Date(c.committedDate))
      const t = totals.get(w) ?? { additions: 0, deletions: 0 }
      totals.set(w, { additions: t.additions + c.additions, deletions: t.deletions + c.deletions })
      const repoMap = perRepo.get(repoName) ?? new Map()
      const r = repoMap.get(w) ?? { additions: 0, deletions: 0 }
      repoMap.set(w, { additions: r.additions + c.additions, deletions: r.deletions + c.deletions })
      perRepo.set(repoName, repoMap)
    }
    if (touched) withData++
  }

  console.log(`[stats] querying ${repos.length} repos via GraphQL history`)
  const BATCH = 8
  let completed = 0
  for (let i = 0; i < repos.length; i += BATCH) {
    const batch = repos.slice(i, i + BATCH)
    await Promise.all(
      batch.map(async (repo) => {
        const authors: CommitAuthor[] = [{ id: userId }, { emails: UNLINKED_AUTHOR_EMAILS }]
        const results = await Promise.all(
          authors.map((author) => fetchAuthoredCommits(repo.owner, repo.name, author, sinceIso)),
        )
        const commits = results.flatMap((r) => r ?? [])
        completed++
        if (completed % 20 === 0 || completed === repos.length) {
          console.log(`[stats] ${completed}/${repos.length}`)
        }
        if (commits && commits.length > 0) {
          ingest(repo.name, commits)
        }
      }),
    )
  }

  const sorted = Array.from(totals.entries()).sort(([a], [b]) => a - b)

  const repoNames = Array.from(perRepo.keys())
  const weeks: WeekStats[] = sorted.map(([w, agg]) => {
    const row: WeekStats = {
      date: new Date(w * 1000).toISOString().slice(0, 10),
      weekTimestamp: w,
      additions: agg.additions,
      deletions: agg.deletions,
      net: agg.additions - agg.deletions,
    }
    for (const repo of repoNames) {
      const v = perRepo.get(repo)?.get(w)
      if (v) row[repo] = v.additions - v.deletions
    }
    return row
  })

  return {
    weeks,
    repoNames,
    repoCount: withData,
    totalAdditions: grandAdditions,
    totalDeletions: grandDeletions,
    totalNet: grandAdditions - grandDeletions,
  }
}

type GraphQLCalendar = {
  data: {
    user: {
      contributionsCollection: {
        contributionCalendar: {
          totalContributions: number
          weeks: Array<{
            firstDay: string
            contributionDays: Array<{ date: string; contributionCount: number; contributionLevel: string }>
          }>
        }
      }
    }
  }
}

const LEVEL_MAP: Record<string, 0 | 1 | 2 | 3 | 4> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
}

async function fetchCalendar() {
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              firstDay
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }
  `
  const { data: json } = await githubJson<GraphQLCalendar>('https://api.github.com/graphql', {
    method: 'POST',
    headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  })
  const cal = json.data.user.contributionsCollection.contributionCalendar
  return {
    totalContributions: cal.totalContributions,
    weeks: cal.weeks.map((w) => ({
      firstDay: w.firstDay,
      days: w.contributionDays.map((d) => ({
        date: d.date,
        count: d.contributionCount,
        level: LEVEL_MAP[d.contributionLevel] ?? 0,
      })),
    })),
  }
}

async function main() {
  const [loc, calendar] = await Promise.all([fetchLocStats(), fetchCalendar()])
  console.log(
    `[stats] all-time totals — added ${loc.totalAdditions}, removed ${loc.totalDeletions}, net ${loc.totalNet}`,
  )
  writeSnapshot({
    generatedAt: new Date().toISOString(),
    weeks: loc.weeks,
    repoNames: loc.repoNames,
    totalAdditions: loc.totalAdditions,
    totalDeletions: loc.totalDeletions,
    totalNet: loc.totalNet,
    calendar,
  })
}

main().catch((err) => {
  // Leave the committed snapshot untouched and fail the refresh job visibly.
  console.error('[fetch-github-data] failed:', err)
  process.exit(1)
})
