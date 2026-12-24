#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { allGroups, groups, missingRequiredGroups, requiredGroupsForChangedFiles } from './gate-checks.mjs'
import { runChecks } from './gate-lib.mjs'

function parseArgs(argv) {
  const options = {
    group: null,
    root: process.cwd(),
    productRoot: process.env.NOMOUS_PRODUCT_ROOT ?? null,
    changedFilesFile: null,
    dryRun: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') options.root = path.resolve(argv[++index])
    else if (arg === '--product-root') options.productRoot = path.resolve(argv[++index])
    else if (arg === '--changed-files') options.changedFilesFile = path.resolve(argv[++index])
    else if (arg === '--group') options.group = argv[++index]
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg.startsWith('--')) throw new Error(`unknown argument ${arg}`)
    else if (!options.group) options.group = arg
    else throw new Error(`unexpected argument ${arg}`)
  }
  if (!options.group) throw new Error('expected a gate group name or "all"')
  return options
}

function readChangedFiles({ root, changedFilesFile }) {
  if (changedFilesFile) {
    return fs
      .readFileSync(changedFilesFile, 'utf8')
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean)
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'fork-changes.json'), 'utf8'))
    return execFileSync('git', ['-C', root, 'diff', '--name-only', manifest.baseline.commit], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split(/\r?\n/u)
      .filter(Boolean)
  } catch {
    return []
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const selectedGroups = options.group === 'all' ? allGroups : [options.group]
  if (selectedGroups.some((group) => !groups[group])) {
    console.error(`unknown gate group ${options.group}; expected all or one of: ${allGroups.join(', ')}`)
    process.exit(2)
  }
  const context = { root: options.root, productRoot: options.productRoot }
  const checks = selectedGroups.flatMap((group) => groups[group](context))
  if (options.dryRun) {
    console.log(JSON.stringify({ status: 'planned', groups: selectedGroups, checks: checks.map((check) => check.name) }, null, 2))
    return
  }
  const result = await runChecks({
    checks,
    onStart: (check) => console.log(`gate check: ${check.name}`),
    onResult: (check) => console.log(`${check.name}: ${check.status} (${check.attempts}x)`),
  })
  const post = { ...result, groups: selectedGroups }

  let changedFiles = []
  try {
    changedFiles = readChangedFiles(options)
  } catch (error) {
    console.error(error.message)
  }
  if (changedFiles.length > 0 && Array.isArray(result.checks)) {
    const manifest = JSON.parse(fs.readFileSync(path.join(options.root, 'fork-changes.json'), 'utf8'))
    const required = requiredGroupsForChangedFiles(manifest, changedFiles)
    const missing = missingRequiredGroups(manifest, changedFiles, selectedGroups)
    post.requiredGroups = required
    post.missingRequiredGroups = missing
    if (missing.length > 0) {
      post.status = 'fail'
      console.error(`missing required gate groups: ${missing.join(', ')}`)
    }
  }

  const artifactDir = path.join(options.root, '.ci-artifacts')
  fs.mkdirSync(artifactDir, { recursive: true })
  fs.writeFileSync(
    path.join(artifactDir, `gate-${options.group.replace(/[^a-z0-9-]/giu, '_')}.json`),
    `${JSON.stringify(post, null, 2)}\n`,
  )
  console.log(JSON.stringify(post, null, 2))
  process.exit(post.status === 'pass' ? 0 : 1)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
