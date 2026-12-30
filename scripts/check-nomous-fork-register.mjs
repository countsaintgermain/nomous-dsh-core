#!/usr/bin/env node
/**
 * Verify the DSH fork change register against the manifest baseline, the
 * changed-file set, the manifest policy invariants, and FORK_CHANGES.md.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import {
  globToRegExp,
  matchesAny,
  validateRegisterSchema,
} from './ci/lib/register-schema.mjs'

function gitResult(root, args) {
  return spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
}

function gitLines(root, args) {
  const result = gitResult(root, args)
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `git ${args.join(' ')} failed`)
  }
  return (result.stdout ?? '').split(/\r?\n/u).filter(Boolean)
}

function sectionBody(doc, headingIndex) {
  const rest = doc.slice(headingIndex)
  const newline = rest.indexOf('\n')
  const afterHeading = rest.slice(newline === -1 ? rest.length : newline + 1)
  const next = afterHeading.search(/^#{1,3} /mu)
  return next === -1 ? afterHeading : afterHeading.slice(0, next)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function fieldText(section, label) {
  const match = section.match(
    new RegExp(`\\*\\*${escapeRegExp(label)}:\\*\\*([\\s\\S]*?)(?=\\n\\*\\*|\\n#{1,3} |$)`, 'iu'),
  )
  return match ? match[1].trim() : ''
}

function checkDocumentation(errors, manifest, doc) {
  const headings = [...doc.matchAll(/^###\s+(FC-\d{3})\b.*$/gmu)]
  const byId = new Map()
  for (const heading of headings) {
    const id = heading[1]
    if (!byId.has(id)) byId.set(id, [])
    byId.get(id).push(heading)
  }
  const entryIds = new Set(
    (Array.isArray(manifest.entries) ? manifest.entries : [])
      .map((entry) => entry?.id)
      .filter((id) => typeof id === 'string'),
  )
  for (const [id, found] of byId) {
    if (!entryIds.has(id)) errors.push(`orphan documentation section: ${id}`)
    if (found.length > 1) errors.push(`duplicate documentation section: ${id}`)
  }
  for (const entry of Array.isArray(manifest.entries) ? manifest.entries : []) {
    const id = typeof entry?.id === 'string' ? entry.id : '(missing id)'
    const found = byId.get(id) ?? []
    if (found.length === 0) {
      errors.push(`missing documentation section: ${id}`)
      continue
    }
    const body = sectionBody(doc, found[0].index)
    if (!fieldText(body, 'Intent')) errors.push(`${id}: missing documentation field: Intent`)
    if (!fieldText(body, 'Why a fork patch')) {
      errors.push(`${id}: missing documentation field: Why a fork patch`)
    }
    if (!fieldText(body, 'Merge notes')) errors.push(`${id}: missing merge notes`)
  }
}

export function checkRegister(root) {
  const errors = []
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path.join(root, 'fork-changes.json'), 'utf8'))
  } catch (error) {
    return { errors: [`cannot read fork-changes.json: ${error.message}`], changed: 0, entries: 0 }
  }

  errors.push(...validateRegisterSchema(manifest))

  const docPath = path.join(root, 'FORK_CHANGES.md')
  let doc = ''
  if (!existsSync(docPath)) errors.push('missing FORK_CHANGES.md')
  else doc = readFileSync(docPath, 'utf8')

  const baseline = manifest.baseline
  let changed = []
  if (baseline && typeof baseline.tag === 'string' && typeof baseline.commit === 'string') {
    const tagCommit = gitResult(root, ['rev-parse', '--verify', `${baseline.tag}^{commit}`])
    if (tagCommit.status !== 0) {
      errors.push(`stale baseline: cannot resolve manifest tag ${baseline.tag} to a commit`)
    } else if (tagCommit.stdout.trim() !== baseline.commit) {
      errors.push(
        `stale baseline: ${baseline.tag} resolves to ${tagCommit.stdout.trim()}, expected ${baseline.commit}`,
      )
    }
    const ancestor = gitResult(root, ['merge-base', '--is-ancestor', baseline.commit, 'HEAD'])
    if (ancestor.status !== 0) {
      errors.push(`stale baseline: ${baseline.commit} is not an ancestor of HEAD`)
    }
    const diff = gitResult(root, ['diff', '--name-only', baseline.commit])
    if (diff.status === 0) {
      const committed = (diff.stdout ?? '').split(/\r?\n/u).filter(Boolean)
      const untracked = gitResult(root, ['ls-files', '--others', '--exclude-standard'])
      const untrackedFiles = (untracked.stdout ?? '').split(/\r?\n/u).filter(Boolean)
      const localOnly = new Set(Array.isArray(manifest.localOnly) ? manifest.localOnly : [])
      changed = [...new Set([...committed, ...untrackedFiles])].filter((file) => !localOnly.has(file))
    } else {
      errors.push(`cannot diff against baseline ${baseline.commit}: ${diff.stderr.trim()}`)
    }
  }

  // Validate that every files glob matches a tracked path and every literal exists.
  let tracked = new Set()
  try {
    tracked = new Set(gitLines(root, ['ls-files']))
    for (const file of gitLines(root, ['ls-files', '--others', '--exclude-standard'])) {
      tracked.add(file)
    }
  } catch (error) {
    errors.push(error.message)
  }
  const entries = Array.isArray(manifest.entries) ? manifest.entries : []
  for (const entry of entries) {
    const id = entry?.id ?? '(missing id)'
    if (!Array.isArray(entry?.files)) continue
    for (const pattern of entry.files) {
      if (typeof pattern !== 'string') continue
      if (!pattern.includes('*')) {
        if (!tracked.has(pattern) && !existsSync(path.join(root, pattern))) {
          errors.push(`${id}: registered literal file does not exist: ${pattern}`)
        }
        continue
      }
      let matched = false
      try {
        const re = globToRegExp(pattern)
        for (const file of tracked) {
          if (re.test(file)) {
            matched = true
            break
          }
        }
      } catch {
        continue // invalid glob is already reported by the schema validator
      }
      if (!matched) errors.push(`${id}: files glob matches no tracked file: ${pattern}`)
    }
  }

  for (const file of changed) {
    const covered = entries.some(
      (entry) => Array.isArray(entry?.files) && matchesAny(file, entry.files),
    )
    if (!covered) errors.push(`unregistered fork file: ${file}`)
  }

  if (doc) checkDocumentation(errors, manifest, doc)

  return { errors, changed: changed.length, entries: entries.length }
}

function parseArgs(argv) {
  const options = { root: process.cwd() }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') options.root = path.resolve(argv[++index])
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/check-nomous-fork-register.mjs [--root <fork checkout>]')
      process.exit(0)
    } else throw new Error(`unknown argument ${arg}`)
  }
  return options
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const options = parseArgs(process.argv.slice(2))
    const result = checkRegister(options.root)
    if (result.errors.length > 0) {
      console.error(
        `Nomous fork register check failed:\n${result.errors.map((error) => `  - ${error}`).join('\n')}`,
      )
      process.exit(1)
    }
    console.log(
      `Nomous fork register OK (${result.entries} entries, ${result.changed} changed files registered)`,
    )
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
