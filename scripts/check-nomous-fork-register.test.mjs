import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { commitAll, createGitRepo, git, writeFiles } from './ci/test-helpers.mjs'
import { checkRegister } from './check-nomous-fork-register.mjs'

function registerRepo() {
  const root = createGitRepo()
  writeFiles(root, { 'src/app.ts': 'export const baseline = true\n' })
  const baseline = commitAll(root, 'baseline')
  git(root, 'tag', 'dsh-v0.3.0-rc.4')
  const manifest = {
    baseline: {
      tag: 'dsh-v0.3.0-rc.4',
      commit: baseline,
      upstream: 'https://github.com/deepseek-ai/deepseek-harness.git',
    },
    globalWatch: ['packages/**'],
    localOnly: [],
    entries: [
      {
        id: 'FC-001',
        title: 'Test change',
        risk: 'P2',
        watch: [],
        owners: ['@countsaintgermain'],
        requires: ['static'],
        auto_merge: 'deny',
        files: ['fork-changes.json', 'FORK_CHANGES.md', 'NOMOUS.md', 'src/**'],
      },
    ],
  }
  writeFiles(root, {
    'fork-changes.json': `${JSON.stringify(manifest, null, 2)}\n`,
    'FORK_CHANGES.md': [
      '# Fork changes',
      '',
      '**Baseline:** `dsh-v0.3.0-rc.4`',
      '',
      '### FC-001 — Test change',
      '',
      '**Intent:** Keep the test change.',
      '',
      '**Why a fork patch:** Upstream has no test change.',
      '',
      '**Merge notes:** Re-run the test after an upstream change.',
      '',
    ].join('\n'),
    'NOMOUS.md': '**Baseline:** `dsh-v0.3.0-rc.4`\n',
    'src/fork.ts': 'export const fork = true\n',
  })
  commitAll(root, 'fork change')
  return root
}

test('a valid register passes the checker', () => {
  const root = registerRepo()
  const result = checkRegister(root)
  assert.deepEqual(result.errors, [])
  assert.equal(result.entries, 1)
  assert.equal(result.changed, 4)
})

test('an unregistered fork file fails the checker', () => {
  const root = registerRepo()
  writeFiles(root, { 'unregistered.txt': 'export const nope = true\n' })
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /unregistered fork file: unregistered\.txt/)
})

test('missing merge notes fail the checker', () => {
  const root = registerRepo()
  const doc = fs.readFileSync(path.join(root, 'FORK_CHANGES.md'), 'utf8')
  fs.writeFileSync(path.join(root, 'FORK_CHANGES.md'), doc.replace(/\*\*Merge notes:\*\*.*\n?/u, '**Merge notes:**\n'))
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /missing merge notes/)
})

test('a manifest tag that resolves to another commit is a stale baseline', () => {
  const root = registerRepo()
  const manifestPath = path.join(root, 'fork-changes.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.baseline.commit = '0'.repeat(40)
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /stale baseline/)
})

test('an invalid files glob is rejected with its entry id', () => {
  const root = registerRepo()
  const manifestPath = path.join(root, 'fork-changes.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.entries[0].files.push('src/[ab].ts')
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /FC-001 files: glob uses unsupported syntax/)
})

test('a missing FC documentation section fails the checker', () => {
  const root = registerRepo()
  const doc = fs.readFileSync(path.join(root, 'FORK_CHANGES.md'), 'utf8')
  fs.writeFileSync(path.join(root, 'FORK_CHANGES.md'), doc.split('### FC-001')[0])
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /missing documentation section: FC-001/)
})

test('a duplicated FC documentation section fails the checker', () => {
  const root = registerRepo()
  const doc = fs.readFileSync(path.join(root, 'FORK_CHANGES.md'), 'utf8')
  fs.appendFileSync(path.join(root, 'FORK_CHANGES.md'), '\n### FC-001 — Duplicate\n')
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /duplicate documentation section: FC-001/)
})

test('a files glob that matches no tracked path fails the checker', () => {
  const root = registerRepo()
  const manifestPath = path.join(root, 'fork-changes.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.entries[0].files.push('does/not/exist/**')
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  const result = checkRegister(root)
  assert.match(result.errors.join('\n'), /files glob matches no tracked file: does\/not\/exist\/\*\*/)
})
