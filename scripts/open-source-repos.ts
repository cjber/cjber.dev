// Which GitHub repositories count as the owner's public projects. A fork exists
// to send changes upstream, so GitHub's fork flag keeps it off the site, as
// does a private repository.
export type Repository = {
  full_name: string
  html_url: string
  description: string | null
  archived: boolean
  fork: boolean
  private: boolean
}

export const isPublicProject = (repo: Repository) => !repo.private && !repo.fork
