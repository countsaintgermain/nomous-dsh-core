import assert from 'node:assert/strict'
import test from 'node:test'

import { riskGate } from './risk-gate.mjs'

test('a P0 candidate is blocked without p0-approved', () => {
  const result = riskGate({ risk: 'P0', labels: ['risk:P0'] })
  assert.equal(result.pass, false)
  assert.match(result.reasons.join('\n'), /p0-approved/u)
})

test('a P0 candidate with p0-approved passes the risk gate', () => {
  assert.equal(riskGate({ risk: 'P0', labels: ['risk:P0', 'p0-approved'] }).pass, true)
})

test('a non-P0 candidate does not need the P0 label', () => {
  assert.equal(riskGate({ risk: 'P1', labels: ['risk:P1'] }).pass, true)
})

test('agent concerns require agent-reviewed', () => {
  assert.equal(riskGate({ risk: 'P1', labels: ['risk:P1'], agentVerdict: 'concerns' }).pass, false)
  assert.equal(
    riskGate({ risk: 'P1', labels: ['risk:P1', 'agent-reviewed'], agentVerdict: 'concerns' }).pass,
    true,
  )
})
