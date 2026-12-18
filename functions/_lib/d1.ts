// The slice of the D1 binding API the /api/ev handler uses. Declared here rather
// than pulling in @cloudflare/workers-types, whose globals clash with the DOM lib
// the Next app type-checks against.

export interface D1Result<T> {
  results: T[]
  meta: { changes: number }
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T>(): Promise<T | null>
  all<T>(): Promise<D1Result<T>>
  run(): Promise<D1Result<unknown>>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
}
