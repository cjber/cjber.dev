import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPublicProject, type Repository } from './open-source-repos'

const repo = (overrides: Partial<Repository>): Repository => ({
  full_name: 'cjber/keeper',
  html_url: 'https://github.com/cjber/keeper',
  description: null,
  archived: false,
  fork: false,
  private: false,
  ...overrides,
})

test('a public repository the owner made is a project', () => {
  assert.equal(isPublicProject(repo({})), true)
})

test('a public fork is not a project, as cjber/pydantic-ai is not', () => {
  assert.equal(isPublicProject(repo({ full_name: 'cjber/pydantic-ai', fork: true })), false)
})

test('a private repository is not a project', () => {
  assert.equal(isPublicProject(repo({ private: true })), false)
})
