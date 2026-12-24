import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { allGroups } from './gate-checks.mjs'

const workflows = path.resolve(import.meta.dirname, '../../.github/workflows')
const read = (name) => fs.readFileSync(path.join(workflows, name), 'utf8')

test('upstream sync detects DSH tags, prepares a PR and keeps auto-merge behind the flag', () => {
  const text = read('upstream-sync.yml')
  assert.match(text, /schedule:/u)
  assert.match(text, /workflow_dispatch:/u)
  assert.match(text, /fetch-depth: 0/u)
  assert.match(text, /git fetch upstream --tags/u)
  assert.match(text, /scripts\/ci\/detect-tag\.mjs/u)
  assert.match(text, /scripts\/ci\/prepare-merge\.mjs/u)
  assert.match(text, /scripts\/ci\/classify-cli\.mjs/u)
  assert.match(text, /AUTO_MERGE_ENABLED/u)
  assert.match(text, /node-version: "26\.15\.1"/u)
  assert.doesNotMatch(text, /AUTO_MERGE_ENABLED: 'true'/u)
})

test('the merge gate defines all eight revalidation groups and the shared gate runner', () => {
  const text = read('merge-gate.yml')
  for (const group of allGroups) assert.match(text, new RegExp(`gate-runner\\.mjs ${group}`, 'u'), group)
  assert.match(text, /pull_request:/u)
  assert.match(text, /node-version: "26\.15\.1"/u)
  assert.match(text, /pnpm\/action-setup@v5\.0\.0/u)
  assert.match(text, /macos-15/u)
  assert.match(text, /vars\.NOMOUS_REPO/u)
  assert.match(text, /secrets\.NOMOUS_REPO_TOKEN/u)
})

test('P0 approval requires the maintainer actor and never enables auto-merge by default', () => {
  const text = read('p0-approval.yml')
  assert.match(text, /github\.event\.label\.name == 'p0-approved'/u)
  assert.match(text, /github\.event\.sender\.login == 'countsaintgermain'/u)
  assert.match(text, /scripts\/ci\/risk-gate\.mjs/u)
  assert.match(text, /if: vars\.AUTO_MERGE_ENABLED == 'true'/u)
})

test('no workflow sets AUTO_MERGE_ENABLED itself', () => {
  for (const file of fs.readdirSync(workflows)) {
    if (!file.endsWith('.yml')) continue
    const text = read(file)
    assert.doesNotMatch(text, /gh variable set AUTO_MERGE_ENABLED/u, file)
  }
})
