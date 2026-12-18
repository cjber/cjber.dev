// Fails with a list of fixes when the hand-written parts of the site drift
// from GitHub: the project groups in lib/projects.ts against the public-repo
// snapshot, and every external link in the source against the live web.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import snapshot from '../lib/open-source.json'
import { GROUPS } from '../lib/projects'

const problems: string[] = []

const repositories = new Map(snapshot.repositories.map((repo) => [repo.name.split('/')[1], repo]))
const grouped = new Set(GROUPS.flatMap((group) => group.projects))
for (const name of grouped) {
  if (!repositories.has(name)) problems.push(`lib/projects.ts lists ${name}, which is not a public repository`)
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

// Template literals and the GitHub API are not pages anyone visits.
const links = new Set(
  ['app', 'components', 'lib']
    .flatMap(sourceFiles)
    .flatMap((file) => readFileSync(file, 'utf8').match(/https:\/\/[^\s'"`<>)]+/g) ?? [])
    .filter((url) => !url.includes('${') && !url.startsWith('https://api.github.com')),
)

// Publishers behind doi.org answer bots with 403, so ask the DOI registry
// whether the DOI resolves instead of fetching the article.
const probe = (url: string) => url.replace('https://doi.org/', 'https://doi.org/api/handles/')

// Only an HTTP answer says a page is gone. A request that never gets one (a
// dropped connection, a timeout, a host that refuses CI runners, as the
// Liverpool repository does) says nothing about the link, so after two tries it
// is reported as a warning and does not fail the job.
const unreachable: string[] = []

async function checkLink(url: string) {
  for (const attempt of [1, 2]) {
    try {
      const response = await fetch(probe(url), { redirect: 'follow', signal: AbortSignal.timeout(20_000) })
      // Sites such as X and Google Scholar answer CI runners with 403 or 429, so
      // only a status that says the page is gone or the site is down counts.
      if ([404, 410].includes(response.status) || response.status >= 500) problems.push(`${url} returns ${response.status}`)
      return
    } catch (error) {
      if (attempt === 2) unreachable.push(`${url} unreachable: ${String(error)}`)
    }
  }
}

Promise.all([...links].map(checkLink)).then(() => {
  for (const warning of unreachable) console.warn(`::warning::${warning}`)
  if (problems.length) {
    console.log(problems.map((problem) => `- ${problem}`).join('\n'))
    process.exit(1)
  }
  console.log(`In sync: ${repositories.size} repositories, ${links.size} links checked.`)
})
