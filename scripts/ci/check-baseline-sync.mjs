#!/usr/bin/env node
/**
 * Compare the manifest baseline with every baseline copy that the fork
 * register and the public bump checklist record.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function readText(file) {
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

function missing(errors, file, expected, present = false) {
  errors.push(
    `${file}: expected ${expected}; ${present ? 'found a different value' : 'value not found'}`,
  )
}

function expectText(errors, root, relative, needles, { forbidden = [] } = {}) {
  const text = readText(path.join(root, relative))
  if (text === null) {
    errors.push(`${relative}: missing file`)
    return
  }
  for (const [label, needle] of needles) {
    if (!text.includes(needle)) missing(errors, relative, `${label} ${JSON.stringify(needle)}`)
  }
  for (const [label, needle] of forbidden) {
    if (text.includes(needle)) {
      errors.push(`${relative}: must not hardcode ${label} ${JSON.stringify(needle)}`)
    }
  }
}

function dshFamilyManifests(coreRoot) {
  const tracked = execFileSync('git', ['-C', coreRoot, 'ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean)
  return tracked.filter(
    (file) => /^packages\/[^/]+\/[^/]+\/package\.json$/u.test(file) || /^apps\/[^/]+\/package\.json$/u.test(file),
  )
}

function checkCore(errors, coreRoot, tag, commit, version) {
  expectText(errors, coreRoot, 'FORK_CHANGES.md', [
    ['baseline tag', tag],
    ['baseline commit', commit],
  ])
  expectText(errors, coreRoot, 'NOMOUS.md', [
    ['baseline tag', tag],
    ['baseline commit', commit],
  ])
  expectText(errors, coreRoot, 'packages/client/ui-brand-official/src/client/NomousAbout.tsx', [
    ['DSH_CLIENT_VERSION', 'DSH_CLIENT_VERSION'],
  ], {
    forbidden: [
      ['baseline tag', tag],
      ['baseline version literal', `'${version}'`],
      ['baseline version literal', `"${version}"`],
    ],
  })
  expectText(errors, coreRoot, 'scripts/check-nomous-fork-register.mjs', [], {
    forbidden: [
      ['baseline tag', tag],
      ['baseline commit', commit],
    ],
  })

  const root = readJson(path.join(coreRoot, 'package.json'))
  if (root.version !== version) {
    missing(errors, 'package.json', `version ${version}`, true)
  }
  for (const relative of dshFamilyManifests(coreRoot)) {
    const file = path.join(coreRoot, relative)
    const manifest = readJson(file)
    if (manifest.version !== version) {
      missing(errors, relative, `version ${version}`, true)
    }
  }
}

const DSH_PREFIX = '@deepseek-ai/dsh-'

function checkProduct(errors, productRoot, tag, commit, version) {
  const manifestPath = path.join(productRoot, 'dsh-plugin/package.json')
  const manifest = readJson(manifestPath)
  if (manifest.engines?.dsh !== version) {
    missing(errors, 'dsh-plugin/package.json engines.dsh', version, true)
  }
  for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries(manifest[section] ?? {})) {
      if (name.startsWith(DSH_PREFIX) && range !== version) {
        errors.push(
          `dsh-plugin/package.json ${section}.${name}: expected ${version}, found ${JSON.stringify(range)}`,
        )
      }
    }
  }

  const lockPath = path.join(productRoot, 'dsh-plugin/package-lock.json')
  if (!existsSync(lockPath)) {
    errors.push('dsh-plugin/package-lock.json: missing file')
  } else {
    const lock = readJson(lockPath)
    const rootPackage = lock.packages?.['']
    if (rootPackage?.engines?.dsh !== version) {
      missing(errors, 'dsh-plugin/package-lock.json engines.dsh', version, true)
    }
    for (const section of ['dependencies', 'peerDependencies', 'devDependencies']) {
      for (const [name, range] of Object.entries(rootPackage?.[section] ?? {})) {
        if (name.startsWith(DSH_PREFIX) && range !== version) {
          errors.push(
            `dsh-plugin/package-lock.json ${section}.${name}: expected ${version}, found ${JSON.stringify(range)}`,
          )
        }
      }
    }
    for (const [name, installed] of Object.entries(lock.packages ?? {})) {
      if (name.startsWith(`node_modules/@deepseek-ai/dsh-`) && installed.version !== version) {
        errors.push(
          `dsh-plugin/package-lock.json ${name}: expected ${version}, found ${JSON.stringify(installed.version)}`,
        )
      }
    }
  }

  expectText(errors, productRoot, 'dsh-plugin/README.md', [
    ['baseline version', version],
    ['baseline tag', tag],
  ])
  expectText(errors, productRoot, 'dsh-plugin/DSH-PORT.md', [
    ['baseline version', version],
    ['baseline tag', tag],
    ['baseline commit', commit],
  ])
  expectText(errors, productRoot, 'TEST-PLAN.md', [
    ['baseline version', version],
    ['baseline tag', tag],
    ['baseline commit', commit],
  ])
  expectText(errors, productRoot, 'dsh-plugin/scripts/check-boundary.mjs', [], {
    forbidden: [['baseline version', `'${version}'`], ['baseline version', `"${version}"`]],
  })
  expectText(errors, productRoot, 'dsh-plugin/scripts/smoke.mjs', [], {
    forbidden: [['baseline version', `'${version}'`], ['baseline version', `"${version}"`]],
  })
  expectText(errors, productRoot, 'acceptance-tests/step-definitions/dsh-nomous-shell.js', [
    ['baseline tag', tag],
    ['baseline commit', commit],
    ['manifest read', 'fork-changes.json'],
  ])
  expectText(
    errors,
    productRoot,
    'openspec/changes/nomous-dsh-port/specs/dsh-nomous-shell/spec.md',
    [
      ['baseline version', version],
      ['baseline tag', tag],
      ['baseline commit', commit],
    ],
  )
}

/**
 * @param {{coreRoot?: string, productRoot?: string}} options
 * @returns {{errors: string[], baseline: {tag: string, commit: string, version: string}}}
 */
export function checkBaselineSync(options = {}) {
  const coreRoot = path.resolve(options.coreRoot ?? process.cwd())
  const productRoot = path.resolve(
    options.productRoot ?? process.env.NOMOUS_PRODUCT_ROOT ?? path.resolve(coreRoot, '../nomous-dsh'),
  )
  const errors = []
  const manifest = readJson(path.join(coreRoot, 'fork-changes.json'))
  const tag = manifest.baseline?.tag
  const commit = manifest.baseline?.commit
  if (typeof tag !== 'string' || typeof commit !== 'string') {
    return { errors: ['fork-changes.json: baseline.tag and baseline.commit are required'], baseline: {} }
  }
  const version = tag.replace(/^dsh-v/u, '')

  if (!existsSync(path.join(productRoot, 'dsh-plugin/package.json'))) {
    errors.push(`product root has no dsh-plugin/package.json: ${productRoot}`)
  } else {
    checkProduct(errors, productRoot, tag, commit, version)
  }
  checkCore(errors, coreRoot, tag, commit, version)
  return { errors, baseline: { tag, commit, version } }
}

function parseArgs(argv) {
  const options = { coreRoot: process.cwd(), productRoot: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--core-root') options.coreRoot = argv[++index]
    else if (arg === '--product-root') options.productRoot = argv[++index]
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/ci/check-baseline-sync.mjs --core-root <core> --product-root <product>')
      process.exit(0)
    } else throw new Error(`unknown argument ${arg}`)
  }
  return options
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const result = checkBaselineSync(parseArgs(process.argv.slice(2)))
    if (result.errors.length > 0) {
      console.error(
        `Baseline consistency check failed:\n${result.errors.map((error) => `  - ${error}`).join('\n')}`,
      )
      process.exit(1)
    }
    console.log(
      `Baseline consistency OK (${result.baseline.tag} @ ${result.baseline.commit.slice(0, 12)})`,
    )
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
