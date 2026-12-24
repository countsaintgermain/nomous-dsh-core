import assert from 'node:assert/strict'
import test from 'node:test'

import { compareVersions } from './lib/semver.mjs'
import { detectTag } from './detect-tag.mjs'

test('detect picks the newest tag above the baseline', () => {
  const result = detectTag({
    baseline: 'dsh-v0.3.0-rc.4',
    tags: ['dsh-v0.3.0-rc.4', 'dsh-v0.3.0-rc.5', 'dsh-v0.3.0-rc.10'],
  })
  assert.equal(result.tag, 'dsh-v0.3.0-rc.10')
  assert.equal(result.explicit, false)
})

test('a stable release sorts above its prereleases', () => {
  assert.equal(compareVersions('dsh-v0.3.0', 'dsh-v0.3.0-rc.10') > 0, true)
  assert.equal(compareVersions('dsh-v0.3.0-rc.10', 'dsh-v0.3.0-rc.9') > 0, true)
  assert.equal(compareVersions('dsh-v0.4.0-alpha.1', 'dsh-v0.3.0') > 0, true)
})

test('no newer tag reports no candidate', () => {
  const result = detectTag({ baseline: 'dsh-v0.3.0-rc.4', tags: ['dsh-v0.3.0-rc.4'] })
  assert.equal(result.tag, null)
  assert.equal(result.reason, 'no-newer-tag')
})

test('a manual dispatch can request a specific tag', () => {
  const result = detectTag({
    baseline: 'dsh-v0.3.0-rc.4',
    tags: ['dsh-v0.3.0-rc.5'],
    requestedTag: 'dsh-v0.3.0-rc.5',
  })
  assert.equal(result.tag, 'dsh-v0.3.0-rc.5')
  assert.equal(result.explicit, true)
  assert.equal(result.prerelease, true)
})
