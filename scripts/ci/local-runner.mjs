#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createManifest, writeArtifact, writeManifest } from './artifacts.mjs'
import { applyAutoMergePolicy, classifyRisk } from './classify-risk.mjs'
import { detectTag } from './detect-tag.mjs'
import { isDshPrerelease } from './lib/semver.mjs'
import { prepareMerge } from './prepare-merge.mjs'

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
}

function readManifest(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'fork-changes.json'), 'utf8'))
}

function changedFiles(root, baseRef, tag) {
  const base = git(root, 'merge-base', baseRef, tag)
  return git(root, 'diff', '--name-only', base, tag)
    .split('\n')
    .filter(Boolean)
}

function createWorktree(root, baseRef) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'nomous-merge-worktree-'))
  fs.rmSync(target, { recursive: true, force: true })
  git(root, 'worktree', 'add', '--detach', target, baseRef)
  return target
}

function removeWorktree(root, target) {
  try {
    git(root, 'worktree', 'remove', '--force', target)
  } catch {
    fs.rmSync(target, { recursive: true, force: true })
  }
}

async function defaultGate({ worktree, productRoot, changedFilesFile }) {
  const runner = path.join(path.dirname(fileURLToPath(import.meta.url)), 'gate-runner.mjs')
  const args = [runner, 'all', '--root', worktree, '--changed-files', changedFilesFile]
  if (productRoot) args.push('--product-root', productRoot)
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const json = result.stdout?.trim().split('\n').slice(-1)[0]
  if (!json) {
    return { status: result.status === 0 ? 'pass' : 'fail', checks: [], stderr: result.stderr }
  }
  return JSON.parse(json)
}

export async function runLocalPipeline({
  root = process.cwd(),
  baseRef = 'nomous/main',
  tag = null,
  productRoot = process.env.NOMOUS_PRODUCT_ROOT ?? null,
  gateRunner = defaultGate,
  artifactRoot = root,
  dryRun = false,
} = {}) {
  const manifest = readManifest(root)
  const baseline = manifest.baseline.tag
  const detection = detectTag({ root, baseline, requestedTag: tag })
  if (!detection.tag) {
    writeArtifact({ root: artifactRoot, name: 'no-candidate', value: { baseline, reason: detection.reason } })
    return { tag: null, baseline, risk: null, autoMerge: 'deny', checks: [], reason: detection.reason }
  }

  const worktree = createWorktree(root, baseRef)
  try {
    const files = changedFiles(root, baseRef, detection.tag)
    const trial = prepareMerge({ root: worktree, baseRef, tag: detection.tag, dryRun: true })
    const conflicts = trial.conflicts
    const preRelease = isDshPrerelease(detection.tag)
    const risk = classifyRisk({
      changedFiles: files,
      entries: manifest.entries ?? [],
      globalWatch: manifest.globalWatch ?? [],
      conflicts: conflicts.map((item) => item.file),
      preRelease,
    })
    if (dryRun) {
      writeArtifact({
        root: artifactRoot,
        name: 'pull-request',
        value: { ...risk, tag: detection.tag, branch: trial.branch, dryRun: true, conflicts },
      })
      return { ...risk, tag: detection.tag, baseline, branch: trial.branch, dryRun: true, conflicts, checks: [] }
    }
    if (conflicts.length > 0) {
      writeArtifact({
        root: artifactRoot,
        name: 'conflict-issue',
        value: { tag: detection.tag, branch: trial.branch, conflicts, risk },
      })
      return { tag: detection.tag, baseline, ...risk, conflicts, checks: [] }
    }

    const merged = prepareMerge({ root: worktree, baseRef, tag: detection.tag })
    const changedFile = path.join(worktree, '.ci-changed-files.txt')
    fs.writeFileSync(changedFile, `${files.join('\n')}\n`)
    const gate = await gateRunner({ worktree, productRoot, changedFilesFile: changedFile })
    const checks = gate.checks ?? []
    const finalRisk = applyAutoMergePolicy({
      classification: classifyRisk({
        changedFiles: files,
        entries: manifest.entries ?? [],
        globalWatch: manifest.globalWatch ?? [],
        conflicts: [],
        preRelease,
      }),
      autoMergeEnabled: process.env.AUTO_MERGE_ENABLED === 'true',
    })
    const value = createManifest({
      baseline,
      upstreamTag: detection.tag,
      forkCommit: git(worktree, 'rev-parse', 'HEAD'),
      risk: finalRisk,
      checks,
    })
    writeManifest({ root: artifactRoot, manifest: value })
    writeArtifact({ root: artifactRoot, name: 'risk', value: finalRisk })
    writeArtifact({
      root: artifactRoot,
      name: 'pull-request',
      value: { tag: detection.tag, branch: merged.branch, risk: finalRisk, checks },
    })
    return { tag: detection.tag, baseline, branch: merged.branch, ...finalRisk, checks }
  } finally {
    removeWorktree(root, worktree)
  }
}

function parseArgs(argv) {
  const options = { root: process.cwd(), baseRef: 'nomous/main', tag: null, productRoot: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') options.root = path.resolve(argv[++index])
    else if (arg === '--base') options.baseRef = argv[++index]
    else if (arg === '--tag') options.tag = argv[++index]
    else if (arg === '--product-root') options.productRoot = path.resolve(argv[++index])
    else if (arg === '--dry-run') options.dryRun = true
    else throw new Error(`unknown argument ${arg}`)
  }
  return options
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runLocalPipeline(parseArgs(process.argv.slice(2)))
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => {
      console.error(error.message)
      process.exit(1)
    })
}
