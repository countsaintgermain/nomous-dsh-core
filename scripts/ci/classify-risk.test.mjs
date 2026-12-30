import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAutoMergePolicy, classifyRisk } from './classify-risk.mjs'

const entries = [
  {
    id: 'FC-002',
    risk: 'P1',
    files: ['packages/client/**'],
    watch: ['packages/client/**'],
    auto_merge: 'allow',
  },
  {
    id: 'FC-004',
    risk: 'P0',
    files: ['packages/host/authentication-nomous/**'],
    watch: [],
    auto_merge: 'deny',
  },
]

test('a touched P0 entry raises the candidate to P0', () => {
  const result = classifyRisk({ changedFiles: ['packages/host/authentication-nomous/src/index.ts'], entries })
  assert.equal(result.risk, 'P0')
  assert.equal(result.autoMerge, 'deny')
})

test('an unknown core path defaults to at least P1', () => {
  const result = classifyRisk({ changedFiles: ['packages/somewhere/core.ts'], entries, globalWatch: [] })
  assert.equal(result.risk, 'P1')
  assert.ok(result.reasons.some((reason) => reason.type === 'unknown-core-path'))
})

test('a globalWatch path is at least P1', () => {
  const result = classifyRisk({
    changedFiles: ['packages/other/file.ts'],
    entries,
    globalWatch: ['packages/other/**'],
  })
  assert.equal(result.risk, 'P1')
  assert.ok(result.reasons.some((reason) => reason.type === 'global-watch'))
})

test('a conflict or an oversized diff is P0', () => {
  const conflicted = classifyRisk({ changedFiles: ['packages/client/x.ts'], entries, conflicts: ['packages/client/x.ts'] })
  assert.equal(conflicted.risk, 'P0')
  const oversized = classifyRisk({
    changedFiles: Array.from({ length: 501 }, (_, index) => `x/${index}.ts`),
    entries,
    globalWatch: ['x/**'],
  })
  assert.equal(oversized.risk, 'P0')
})

test('a workflow or risk-configuration change is P0', () => {
  const result = classifyRisk({ changedFiles: ['.github/workflows/upstream-sync.yml'], entries })
  assert.equal(result.risk, 'P0')
  assert.equal(result.autoMerge, 'deny')
})

test('a prerelease candidate is P0 and denies auto-merge', () => {
  const result = classifyRisk({ changedFiles: ['packages/client/x.ts'], entries, preRelease: true })
  assert.equal(result.risk, 'P0')
  assert.equal(result.autoMerge, 'deny')
})

test('an agent may raise but not lower the deterministic risk', () => {
  const raised = classifyRisk({ changedFiles: ['packages/client/x.ts'], entries, agentRisk: 'P0' })
  assert.equal(raised.risk, 'P0')
  const unchanged = classifyRisk({
    changedFiles: ['packages/host/authentication-nomous/src/index.ts'],
    entries,
    agentRisk: 'P3',
  })
  assert.equal(unchanged.risk, 'P0')
})

test('AUTO_MERGE_ENABLED=false denies auto-merge for an allowed P1 candidate', () => {
  const result = classifyRisk({ changedFiles: ['packages/client/x.ts'], entries })
  assert.equal(result.risk, 'P1')
  assert.equal(result.autoMerge, 'allow')
  assert.equal(applyAutoMergePolicy({ classification: result, autoMergeEnabled: false }).autoMerge, 'deny')
  assert.equal(applyAutoMergePolicy({ classification: result, autoMergeEnabled: true }).autoMerge, 'allow')
})
