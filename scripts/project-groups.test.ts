import assert from 'node:assert/strict'
import { test } from 'node:test'
import snapshot from '../lib/open-source.json'
import { EXCLUDED, GROUPS, PROJECT_NAMES } from '../lib/projects'
import { projectGroupProblems } from './project-groups'

const repos = [{ name: 'cjber/keeper' }]
const groups = [{ name: 'Developer tools', projects: ['keeper'] }]
const names = { keeper: 'Keeper' }

test('the project groups and names match the snapshot', () => {
  assert.deepEqual(projectGroupProblems(snapshot.repositories, GROUPS, PROJECT_NAMES, EXCLUDED), [])
})

test('a grouped repository missing from the snapshot is reported', () => {
  assert.deepEqual(projectGroupProblems(repos, [{ name: 'Tools', projects: ['gone'] }], {}, []), [
    'lib/projects.ts lists gone, which is not a public repository',
  ])
})

test('a product name with no group is reported as dead', () => {
  assert.deepEqual(projectGroupProblems(repos, groups, { ...names, stale: 'Stale' }, []), [
    'lib/projects.ts names stale, which is in no group',
  ])
})

test('a project listed twice or in a group and excluded is reported', () => {
  assert.deepEqual(
    projectGroupProblems(repos, [...groups, { name: 'Again', projects: ['keeper'] }], names, ['keeper']),
    ['lib/projects.ts lists keeper more than once', 'lib/projects.ts lists keeper in a group even though it is excluded'],
  )
})
