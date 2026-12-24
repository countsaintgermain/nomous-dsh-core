import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { commitAll, createGitRepo, git, writeFiles } from './test-helpers.mjs'
import { prepareMerge } from './prepare-merge.mjs'

function repoWithConflict() {
  const root = createGitRepo()
  writeFiles(root, { 'src/core.ts': 'export const value = 1\n' })
  const baseline = commitAll(root, 'baseline')
  git(root, 'tag', 'dsh-v0.3.0-rc.4')
  git(root, 'switch', '-q', '-c', 'nomous/main')
  writeFiles(root, { 'src/core.ts': 'export const value = 2\n' })
  writeFiles(root, {
    'fork-changes.json': `${JSON.stringify(
      {
        baseline: { tag: 'dsh-v0.3.0-rc.4', commit: baseline, upstream: 'u' },
        globalWatch: ['src/**'],
        entries: [
          {
            id: 'FC-001',
            title: 'Test change',
            risk: 'P1',
            watch: [],
            owners: ['@test'],
            requires: ['static'],
            auto_merge: 'deny',
            files: ['src/**'],
          },
        ],
      },
      null,
      2,
    )}\n`,
  })
  commitAll(root, 'fork change')
  git(root, 'switch', '-q', '-c', 'upstream-work', baseline)
  writeFiles(root, { 'src/core.ts': 'export const value = 3\n' })
  commitAll(root, 'upstream change')
  git(root, 'tag', 'dsh-v0.3.0-rc.5')
  git(root, 'switch', '-q', 'nomous/main')
  return root
}

test('prepare-merge maps a conflict to the owning FC entry without creating a branch', () => {
  const root = repoWithConflict()
  const result = prepareMerge({ root, baseRef: 'nomous/main', tag: 'dsh-v0.3.0-rc.5', dryRun: true })
  assert.equal(result.clean, false)
  assert.equal(result.branch, 'merge/upstream-v0.3.0-rc.5')
  assert.equal(result.conflicts[0].file, 'src/core.ts')
  assert.deepEqual(result.conflicts[0].entries, ['FC-001'])
  const branches = git(root, 'branch', '--list', 'merge/upstream-*')
  assert.equal(branches, '')
})
