import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { runLocalPipeline } from './local-runner.mjs'
import { commitAll, createGitRepo, git, writeFiles } from './test-helpers.mjs'

function localFixture() {
  const root = createGitRepo()
  writeFiles(root, { 'src/base.ts': 'export const base = 1\n' })
  const baseline = commitAll(root, 'baseline')
  git(root, 'tag', 'dsh-v0.3.0-rc.4')
  git(root, 'switch', '-q', '-c', 'nomous/main')
  writeFiles(root, {
    'fork-changes.json': `${JSON.stringify(
      {
        baseline: {
          tag: 'dsh-v0.3.0-rc.4',
          commit: baseline,
          upstream: 'https://example.invalid/upstream.git',
        },
        globalWatch: ['packages/**'],
        entries: [
          {
            id: 'FC-001',
            title: 'Docs',
            risk: 'P2',
            watch: [],
            owners: ['@test'],
            requires: ['static'],
            auto_merge: 'deny',
            files: ['docs/**'],
          },
        ],
      },
      null,
      2,
    )}\n`,
    'docs/guide.md': 'baseline guide\n',
  })
  commitAll(root, 'fork change')
  git(root, 'switch', '-q', '-c', 'upstream-next', baseline)
  writeFiles(root, { 'src/base.ts': 'export const base = 2\n' })
  commitAll(root, 'upstream change')
  git(root, 'tag', 'dsh-v0.3.0-rc.5')
  git(root, 'switch', '-q', 'nomous/main')
  return root
}

test('the local runner runs the injected gate on a clean candidate and writes evidence', async () => {
  const root = localFixture()
  let seenFiles = ''
  const result = await runLocalPipeline({
    root,
    tag: null,
    gateRunner: async ({ changedFilesFile }) => {
      seenFiles = fs.readFileSync(changedFilesFile, 'utf8')
      return { status: 'pass', checks: [{ name: 'static', status: 'pass' }] }
    },
  })
  assert.equal(result.tag, 'dsh-v0.3.0-rc.5')
  assert.equal(result.branch, 'merge/upstream-v0.3.0-rc.5')
  assert.equal(seenFiles.trim(), 'src/base.ts')
  assert.equal(result.autoMerge, 'deny')
  assert.equal(fs.existsSync(path.join(root, '.ci-artifacts', 'manifest.json')), true)
  assert.match(git(root, 'branch', '--list'), /merge\/upstream-v0\.3\.0-rc\.5/u)
})

test('the local runner dry-run reports the candidate without creating a merge branch', async () => {
  const root = localFixture()
  const result = await runLocalPipeline({
    root,
    dryRun: true,
    gateRunner: async () => {
      throw new Error('the dry run must not run the gate')
    },
  })
  assert.equal(result.dryRun, true)
  assert.equal(result.tag, 'dsh-v0.3.0-rc.5')
  assert.equal(git(root, 'branch', '--list', 'merge/upstream-*'), '')
})

test('the local runner reports no candidate when the baseline is the newest tag', async () => {
  const root = createGitRepo()
  writeFiles(root, { 'src/base.ts': 'export const base = 1\n' })
  const baseline = commitAll(root, 'baseline')
  git(root, 'tag', 'dsh-v0.3.0-rc.4')
  writeFiles(root, {
    'fork-changes.json': `${JSON.stringify(
      {
        baseline: { tag: 'dsh-v0.3.0-rc.4', commit: baseline, upstream: 'https://example.invalid/upstream.git' },
        globalWatch: ['x/**'],
        entries: [],
      },
      null,
      2,
    )}\n`,
  })
  commitAll(root, 'fork change')
  const result = await runLocalPipeline({ root, gateRunner: async () => ({ status: 'pass', checks: [] }) })
  assert.equal(result.tag, null)
  assert.equal(result.reason, 'no-newer-tag')
})
