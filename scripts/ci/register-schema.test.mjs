import assert from 'node:assert/strict'
import test from 'node:test'

import {
  GATE_GROUPS,
  globToRegExp,
  matchesAny,
  validateGlob,
  validateRegisterSchema,
} from './lib/register-schema.mjs'

function manifest(overrides = {}) {
  return {
    baseline: {
      tag: 'dsh-v0.3.0-rc.4',
      commit: '22a53e17f6b4c38096bfa655da76c46f2f9887b3',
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
        auto_merge: 'allow',
        files: ['src/**'],
      },
    ],
    ...overrides,
  }
}

test('the eight DSH gate groups are the closed requires enum', () => {
  assert.deepEqual(GATE_GROUPS, [
    'static',
    'core-tests',
    'typert-artifacts',
    'dsh-plugin',
    'dsh-acceptance',
    'spec-validate',
    'packaged-gate',
    'register-check',
  ])
  assert.deepEqual(validateRegisterSchema(manifest()), [])
})

test('glob star stays inside one path segment while double star spans paths', () => {
  assert.equal(globToRegExp('src/*.ts').test('src/app.ts'), true)
  assert.equal(globToRegExp('src/*.ts').test('src/a/app.ts'), false)
  assert.equal(globToRegExp('src/**/*.ts').test('src/a/app.ts'), true)
  assert.equal(globToRegExp('src/**').test('src'), true)
  assert.equal(globToRegExp('src/**').test('src/a/b.ts'), true)
  assert.equal(matchesAny('packages/client/x.ts', ['packages/**']), true)
})

test('glob validation rejects escaping and unsupported syntax', () => {
  for (const pattern of ['/src/**', '../src/**', 'src/[ab].ts', 'src/***', 'src\\app.ts', '']) {
    assert.notEqual(validateGlob(pattern), null, pattern)
  }
  assert.equal(validateGlob('src/**/*.ts'), null)
})

test('an unknown required gate fails schema validation', () => {
  const value = manifest()
  value.entries[0].requires = ['not-a-gate']
  assert.match(validateRegisterSchema(value).join('\n'), /unknown required gate/)
})

test('a P0 entry must deny auto-merge', () => {
  const value = manifest()
  value.entries[0].risk = 'P0'
  value.entries[0].auto_merge = 'allow'
  assert.match(validateRegisterSchema(value).join('\n'), /P0 entries must set auto_merge to deny/)
})

test('an entry that owns workflow configuration must deny auto-merge', () => {
  const value = manifest()
  value.entries[0].files = ['.github/workflows/**']
  assert.match(validateRegisterSchema(value).join('\n'), /workflow or risk-configuration/)
})

test('a watch list may be empty for a documentation entry', () => {
  assert.deepEqual(validateRegisterSchema(manifest()), [])
})
