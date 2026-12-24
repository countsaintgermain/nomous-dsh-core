#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { classifyRisk } from './classify-risk.mjs'
import { isDshPrerelease } from './lib/semver.mjs'

function parseArgs(argv) {
  const options = { root: process.cwd(), baseRef: 'nomous/main', tag: null, changed: null, preRelease: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') options.root = path.resolve(argv[++index])
    else if (arg === '--base') options.baseRef = argv[++index]
    else if (arg === '--tag') options.tag = argv[++index]
    else if (arg === '--changed') options.changed = argv[++index]
    else if (arg === '--pre-release') options.preRelease = true
    else throw new Error(`unknown argument ${arg}`)
  }
  return options
}

function changedFiles({ root, baseRef, tag, changed }) {
  if (changed) return changed.split(',').map((file) => file.trim()).filter(Boolean)
  if (!tag) return []
  const base = execFileSync('git', ['-C', root, 'merge-base', baseRef, tag], { encoding: 'utf8' }).trim()
  return execFileSync('git', ['-C', root, 'diff', '--name-only', base, tag], { encoding: 'utf8' })
    .split(/\r?\n/u)
    .filter(Boolean)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const options = parseArgs(process.argv.slice(2))
    const manifest = JSON.parse(fs.readFileSync(path.join(options.root, 'fork-changes.json'), 'utf8'))
    const changed = changedFiles(options)
    const preRelease = options.preRelease ?? (options.tag ? isDshPrerelease(options.tag) : false)
    console.log(
      JSON.stringify(
        classifyRisk({
          changedFiles: changed,
          entries: manifest.entries ?? [],
          globalWatch: manifest.globalWatch ?? [],
          preRelease,
        }),
        null,
        2,
      ),
    )
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
