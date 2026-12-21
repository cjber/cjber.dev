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

test('a display name for an ungrouped snapshot repository is allowed', () => {
  assert.deepEqual(projectGroupProblems([...repos, { name: 'cjber/other' }], groups, { ...names, other: 'Other' }, []), [])
})

test('a product name missing from the snapshot is reported as dead', () => {
  assert.deepEqual(projectGroupProblems(repos, groups, { ...names, stale: 'Stale' }, []), [
    'lib/projects.ts names stale, which is not a public repository',
  ])
})

test('a project listed twice is reported', () => {
  assert.deepEqual(projectGroupProblems(repos, [...groups, { name: 'Again', projects: ['keeper'] }], {}, []), [
    'lib/projects.ts lists keeper more than once',
  ])
})

test('a duplicate missing project reports its missing repository once, even with a display name', () => {
  assert.deepEqual(
    projectGroupProblems(
      repos,
      [...groups, { name: 'One', projects: ['gone'] }, { name: 'Two', projects: ['gone'] }],
      { ...names, gone: 'Gone' },
      [],
    ),
    ['lib/projects.ts lists gone more than once', 'lib/projects.ts lists gone, which is not a public repository'],
  )
})

test('a project listed in a group and excluded is reported', () => {
  assert.deepEqual(projectGroupProblems(repos, groups, {}, ['keeper']), [
    'lib/projects.ts lists keeper in a group even though it is excluded',
  ])
})
