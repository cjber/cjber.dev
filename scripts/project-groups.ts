export type SnapshotRepository = { name: string }
export type ProjectGroup = { name: string; projects: string[] }

export function projectGroupProblems(
  repositories: SnapshotRepository[],
  groups: ProjectGroup[],
  projectNames: Record<string, string>,
  excluded: string[],
): string[] {
  const problems: string[] = []
  const known = new Set(repositories.map((repo) => repo.name.split('/')[1]))
  const grouped = new Set<string>()
  for (const group of groups) {
    for (const name of group.projects) {
      if (grouped.has(name)) problems.push(`lib/projects.ts lists ${name} more than once`)
      grouped.add(name)
    }
  }
  for (const name of grouped) {
    if (!known.has(name)) problems.push(`lib/projects.ts lists ${name}, which is not a public repository`)
  }
  for (const name of Object.keys(projectNames)) {
    if (!known.has(name) && !grouped.has(name)) problems.push(`lib/projects.ts names ${name}, which is not a public repository`)
  }
  for (const name of excluded) {
    if (grouped.has(name)) problems.push(`lib/projects.ts lists ${name} in a group even though it is excluded`)
  }
  return problems
}
