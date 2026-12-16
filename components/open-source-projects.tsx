import snapshot from '@/lib/open-source.json'
import icons from '@/lib/project-icons.json'
import { EXCLUDED, GROUPS, OTHER_GROUP, PROJECT_NAMES, RESEARCH_GROUP } from '@/lib/projects'

type Repository = (typeof snapshot.repositories)[number]

const excluded = new Set(EXCLUDED)
const groups = [
  ...GROUPS,
  { name: OTHER_GROUP, projects: [] as string[] },
  { name: RESEARCH_GROUP, projects: [] as string[] },
]

function RepositoryRow({ repository }: { repository: Repository }) {
  const name = repository.name.split('/')[1]
  const title = PROJECT_NAMES[name] ?? name
  const mark = icons[name as keyof typeof icons]
  return (
    <li className="py-4 flex items-start gap-4">
      {mark ? (
        // eslint-disable-next-line @next/next/no-img-element -- Preserve each project's existing mark.
        <img src={mark.icon} alt="" width={mark.wide ? 96 : 40} height="40" loading="lazy" className={`${mark.wide ? "w-24 bg-zinc-100 p-1" : "w-10"} h-10 object-contain shrink-0 rounded-md`} />
      ) : (
        <span className="w-10 h-10 shrink-0 rounded-md border border-border/60 text-muted-foreground grid place-items-center" aria-hidden>
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10l2 2h6.5A1.5 1.5 0 0 1 20 7.5v11A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5z" />
          </svg>
        </span>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-4">
          <a href={repository.url} target="_blank" rel="noopener noreferrer" className="font-mono text-base hover:text-primary transition-colors break-words">
            {title}
          </a>
        </div>
        {repository.description && <p className="font-mono text-sm text-muted-foreground mt-1 leading-relaxed break-words">{repository.description}</p>}
      </div>
    </li>
  )
}

export function OpenSourceProjects() {
  const repositories = snapshot.repositories.filter(repository => !excluded.has(repository.name.split('/')[1]))
  const categorized = new Set(groups.flatMap(group => group.projects))
  return (
    <section className="mb-12">
      <h2 className="font-mono text-lg mb-2">Open source</h2>
      <p className="font-mono text-sm text-muted-foreground mb-6">Tools and addons I maintain, and archived research code.</p>
      {groups.map(group => {
        const members = repositories.filter(repository => {
          const name = repository.name.split('/')[1]
          if (group.projects.length) return group.projects.includes(name)
          if (categorized.has(name)) return false
          return group.name === RESEARCH_GROUP ? repository.archived : !repository.archived
        }).sort((a, b) => a.name.localeCompare(b.name))
        if (members.length === 0) return null
        const active = members.filter(repository => !repository.archived)
        const archived = members.filter(repository => repository.archived)
        return (
          <div key={group.name} className="mb-8">
            <h3 className="font-mono text-xs uppercase tracking-wider text-muted-foreground mb-2">{group.name}</h3>
            <ul className="divide-y divide-border/40">{active.map(repository => <RepositoryRow key={repository.name} repository={repository} />)}</ul>
            {archived.length > 0 && (
              <details className="mt-3">
                <summary className="font-mono text-sm cursor-pointer hover:text-primary">Archived projects ({archived.length})</summary>
                <ul className="divide-y divide-border/40 mt-3">{archived.map(repository => <RepositoryRow key={repository.name} repository={repository} />)}</ul>
              </details>
            )}
          </div>
        )
      })}
      <p className="font-mono text-xs text-muted-foreground mt-6">Updated {snapshot.generatedAt.slice(0, 10)}. <a href={`https://github.com/${snapshot.username}`} target="_blank" rel="noopener noreferrer" className="hover:text-primary">GitHub profile</a></p>
    </section>
  )
}
