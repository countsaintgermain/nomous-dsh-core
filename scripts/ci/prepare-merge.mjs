#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { matchesAny } from './lib/register-schema.mjs'

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
}

function readEntries(root) {
  const manifestPath = path.join(root, 'fork-changes.json')
  if (!fs.existsSync(manifestPath)) return []
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8')).entries ?? []
}

function conflictMap(files, entries) {
  return files.map((file) => ({
    file,
    entries: entries
      .filter((entry) => matchesAny(file, [...(entry.files ?? []), ...(entry.watch ?? [])]))
      .map((entry) => entry.id),
  }))
}

function mergeTree(root, baseRef, tag) {
  const result = spawnSync('git', ['-C', root, 'merge-tree', '--write-tree', '--name-only', baseRef, tag], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(result.stderr.trim() || `merge-tree failed with status ${result.status}`)
  }
  const lines = result.stdout.split('\n').map((line) => line.trim()).filter(Boolean)
  return result.status === 1
    ? lines.slice(1).filter((line) => !line.startsWith('CONFLICT') && !line.startsWith('Auto-merging'))
    : []
}

export function branchForTag(tag) {
  return `merge/upstream-v${tag.replace(/^dsh-v/u, '')}`
}

export function prepareMerge({
  root = process.cwd(),
  baseRef = 'nomous/main',
  tag,
  branch = tag ? branchForTag(tag) : null,
  dryRun = false,
} = {}) {
  if (!tag) throw new Error('a target tag is required')
  if (!branch) throw new Error('a merge branch name is required')
  if (git(root, 'status', '--porcelain')) throw new Error('the fork working tree must be clean')

  const entries = readEntries(root)
  const conflicted = mergeTree(root, baseRef, tag)
  const conflicts = conflictMap(conflicted, entries)
  if (dryRun || conflicts.length > 0) {
    return { branch, tag, clean: conflicts.length === 0, conflicts, dryRun }
  }

  git(root, 'switch', '-c', branch, baseRef)
  git(root, 'merge', '--no-ff', '--no-edit', tag)
  return { branch, tag, clean: true, conflicts: [], dryRun: false }
}

function parseArgs(argv) {
  const options = { root: process.cwd(), baseRef: 'nomous/main', tag: null, branch: null, dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') options.root = path.resolve(argv[++index])
    else if (arg === '--base') options.baseRef = argv[++index]
    else if (arg === '--tag') options.tag = argv[++index]
    else if (arg === '--branch') options.branch = argv[++index]
    else if (arg === '--dry-run') options.dryRun = true
    else throw new Error(`unknown argument ${arg}`)
  }
  if (!options.branch && options.tag) options.branch = branchForTag(options.tag)
  return options
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    console.log(JSON.stringify(prepareMerge(parseArgs(process.argv.slice(2))), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
