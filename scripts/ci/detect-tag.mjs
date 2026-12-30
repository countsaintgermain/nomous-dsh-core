#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { compareVersions, isDshPrerelease, isMergeCandidateTag, parseDshTag } from './lib/semver.mjs'

function listTags(root) {
  return execFileSync('git', ['tag', '--list', 'dsh-v*'], { cwd: root, encoding: 'utf8' })
    .split(/\r?\n/u)
    .map((tag) => tag.trim())
    .filter(Boolean)
}

export function detectTag({ root = process.cwd(), baseline, requestedTag = null, tags = null } = {}) {
  if (!baseline) throw new Error('a baseline tag is required')
  if (!parseDshTag(baseline)) throw new Error(`baseline ${baseline} is not a dsh-v<semver> tag`)
  const allTags = tags ?? listTags(root)
  if (requestedTag) {
    if (!allTags.includes(requestedTag)) throw new Error(`requested tag ${requestedTag} not found in ${root}`)
    return { tag: requestedTag, baseline, explicit: true, prerelease: isDshPrerelease(requestedTag) }
  }
  const newer = allTags
    .filter((tag) => isMergeCandidateTag(tag) && compareVersions(tag, baseline) > 0)
    .sort(compareVersions)
  const candidate = newer.at(-1) ?? null
  if (!candidate) {
    return { tag: null, baseline, explicit: false, reason: 'no-newer-tag' }
  }
  return { tag: candidate, baseline, explicit: false, prerelease: isDshPrerelease(candidate) }
}

function parseArgs(argv) {
  const options = { root: process.cwd(), baseline: null, requestedTag: null, dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') options.root = path.resolve(argv[++index])
    else if (arg === '--base') options.baseline = argv[++index]
    else if (arg === '--tag') options.requestedTag = argv[++index]
    else if (arg === '--dry-run') options.dryRun = true
    else throw new Error(`unknown argument ${arg}`)
  }
  return options
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const options = parseArgs(process.argv.slice(2))
    const manifest = JSON.parse(fs.readFileSync(path.join(options.root, 'fork-changes.json'), 'utf8'))
    const baseline = options.baseline ?? manifest.baseline?.tag
    console.log(JSON.stringify(detectTag({ ...options, baseline }), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
