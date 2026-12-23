#!/usr/bin/env node
/** Verify the Nomous fork change register covers every changed file and stays inside the shell boundary. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(readFileSync(resolve(root, 'fork-changes.json'), 'utf8'))
const errors = []

if (manifest.baseline?.tag !== 'dsh-v0.3.0-rc.4') errors.push('baseline tag must be dsh-v0.3.0-rc.4')
if (manifest.baseline?.commit !== '22a53e17f6b4c38096bfa655da76c46f2f9887b3') {
  errors.push('baseline commit must be 22a53e17f6b4c38096bfa655da76c46f2f9887b3')
}
if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) errors.push('register has no entries')

const allowedCategory = /identity|branding|prun|auth|update|packag|fork documentation/iu
const registered = new Set()
const ids = new Set()
for (const entry of manifest.entries ?? []) {
  if (!/^FC-\d{3}$/u.test(entry.id ?? '')) errors.push(`invalid id: ${String(entry.id)}`)
  if (ids.has(entry.id)) errors.push(`duplicate id: ${entry.id}`)
  ids.add(entry.id)
  if (!allowedCategory.test(entry.title ?? '')) errors.push(`${entry.id} title is outside the fork boundary: ${entry.title}`)
  if (!/^P[0-4]$/u.test(entry.risk ?? '')) errors.push(`${entry.id} has invalid risk: ${String(entry.risk)}`)
  if (!Array.isArray(entry.owners) || entry.owners.length === 0) errors.push(`${entry.id} needs an owner`)
  if (!Array.isArray(entry.requires)) errors.push(`${entry.id} needs a requires list`)
  if (!Array.isArray(entry.files) || entry.files.length === 0) errors.push(`${entry.id} has no files`)
  for (const file of entry.files ?? []) {
    registered.add(file)
    if (!existsSync(resolve(root, file))) errors.push(`${entry.id} registers missing file: ${file}`)
  }
}

const base = manifest.baseline?.commit ?? 'HEAD'
const diff = execFileSync('git', ['diff', '--name-only', base], { cwd: root, encoding: 'utf8' })
  .split(/\r?\n/u).filter(Boolean)
const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split(/\r?\n/u).filter(Boolean)
const changed = [...new Set([...diff, ...untracked])]
  .filter(file => !file.startsWith('.desktop-build/') && !file.startsWith('.dsh-build/'))
for (const file of changed) {
  if (!registered.has(file)) errors.push(`unregistered fork file: ${file}`)
}

if (errors.length > 0) {
  console.error(`Nomous fork register check failed:\n${errors.map(error => `  - ${error}`).join('\n')}`)
  process.exit(1)
}
console.log(`Nomous fork register OK (${manifest.entries.length} entries, ${changed.length} changed files registered)`)
