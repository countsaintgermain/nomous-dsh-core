import assert from 'node:assert/strict'
import test from 'node:test'

import { allGroups, groups, missingRequiredGroups, requiredGroupsForChangedFiles } from './gate-checks.mjs'
import { runChecks, runCommand } from './gate-lib.mjs'

const manifest = {
  entries: [
    {
      id: 'FC-001',
      requires: ['register-check'],
      files: ['docs/**'],
      watch: [],
    },
    {
      id: 'FC-004',
      requires: ['static', 'core-tests', 'packaged-gate'],
      files: ['packages/host/authentication-nomous/**'],
      watch: [],
    },
  ],
}

test('the gate defines exactly the eight DSH groups', () => {
  assert.deepEqual(allGroups, [
    'static',
    'core-tests',
    'typert-artifacts',
    'dsh-plugin',
    'dsh-acceptance',
    'spec-validate',
    'packaged-gate',
    'register-check',
  ])
  assert.deepEqual(Object.keys(groups), allGroups)
})

test('requires is the union of the touched entries', () => {
  assert.deepEqual(requiredGroupsForChangedFiles(manifest, ['docs/guide.md']), ['register-check'])
  assert.deepEqual(
    requiredGroupsForChangedFiles(manifest, ['packages/host/authentication-nomous/src/index.ts']),
    ['static', 'core-tests', 'packaged-gate'],
  )
})

test('a missing required gate blocks the candidate', () => {
  assert.deepEqual(
    missingRequiredGroups(manifest, ['packages/host/authentication-nomous/src/index.ts'], ['static']),
    ['core-tests', 'packaged-gate'],
  )
})

test('runChecks reports a green gate and records attempts', async () => {
  const result = await runChecks({
    checks: [{ name: 'one', command: 'x', args: [] }],
    run: async () => ({ status: 'pass' }),
  })
  assert.equal(result.status, 'pass')
  assert.equal(result.checks[0].attempts, 1)
})

test('a deterministic failure fails the gate and is retried at most once', async () => {
  let calls = 0
  const result = await runChecks({
    checks: [{ name: 'deterministic', command: 'x', args: [] }],
    run: async () => {
      calls += 1
      return { status: 'fail' }
    },
  })
  assert.equal(result.status, 'fail')
  assert.equal(calls, 2)
  assert.equal(result.checks[0].attempts, 2)
})

test('a failed check is not made green by the rest of the checks', async () => {
  const result = await runChecks({
    checks: [
      { name: 'pass', command: 'x', args: [] },
      { name: 'fail', command: 'x', args: [] },
    ],
    run: async (check) => ({ status: check.name === 'pass' ? 'pass' : 'fail' }),
    retries: 0,
  })
  assert.equal(result.status, 'fail')
})

test('gate commands default the Vitest timeout budget to 90 seconds', async () => {
  const original = process.env.DSH_COVERAGE_TEST_TIMEOUT_MS
  delete process.env.DSH_COVERAGE_TEST_TIMEOUT_MS
  try {
    const result = await runCommand({
      name: 'default-timeout',
      command: process.execPath,
      args: ['-e', 'process.stdout.write(process.env.DSH_COVERAGE_TEST_TIMEOUT_MS ?? "")'],
      cwd: process.cwd(),
      stream: false,
    })
    assert.equal(result.status, 'pass')
    assert.equal(result.stdout, '90000')
  } finally {
    if (original === undefined) delete process.env.DSH_COVERAGE_TEST_TIMEOUT_MS
    else process.env.DSH_COVERAGE_TEST_TIMEOUT_MS = original
  }
})

test('an explicit gate timeout budget overrides the default', async () => {
  const result = await runCommand({
    name: 'explicit-timeout',
    command: process.execPath,
    args: ['-e', 'process.stdout.write(process.env.DSH_COVERAGE_TEST_TIMEOUT_MS ?? "")'],
    cwd: process.cwd(),
    env: { DSH_COVERAGE_TEST_TIMEOUT_MS: '120000' },
    stream: false,
  })
  assert.equal(result.status, 'pass')
  assert.equal(result.stdout, '120000')
})
