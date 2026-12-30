/** The eight DSH revalidation gate groups. One definition for local and CI runs. */
import path from 'node:path'

import { GATE_GROUPS, matchesAny } from './lib/register-schema.mjs'

const check = (name, command, args, cwd, env = {}, extra = {}) => ({
  name,
  command,
  args,
  cwd,
  env,
  ...extra,
})

function productPath({ productRoot }, relative) {
  if (!productRoot) throw new Error('the gate needs --product-root (or NOMOUS_PRODUCT_ROOT) for product checks')
  return path.join(productRoot, relative)
}

export function staticChecks({ root }) {
  return [
    check('install', 'pnpm', ['install', '--frozen-lockfile'], root),
    check('build', 'pnpm', ['run', 'build'], root),
    check('typecheck', 'pnpm', ['run', 'typecheck'], root),
    check('lint', 'pnpm', ['run', 'lint'], root),
  ]
}

export function coreTestChecks({ root }) {
  return [
    check('ci-unit', 'pnpm', ['run', 'check:ci:unit'], root, {}, { timeout: 45 * 60 * 1000 }),
    check(
      'desktop-regressions',
      'pnpm',
      [
        'exec',
        'vitest',
        'run',
        'apps/desktop/tests/web-document.spec.ts',
        'apps/desktop/tests/nomous-auth-gate.spec.ts',
      ],
      root,
    ),
  ]
}

export function typertArtifactChecks({ root, productRoot }) {
  const dshPlugin = productPath({ productRoot }, 'dsh-plugin')
  return [
    check('typert-build', 'npm', ['--prefix', dshPlugin, 'run', 'build'], root),
    check('typert-typecheck', 'npm', ['--prefix', dshPlugin, 'run', 'typecheck'], root),
    check(
      'typert-remote-contract',
      'npm',
      ['exec', '--', 'vitest', 'run', 'test/remote-export.test.ts'],
      dshPlugin,
    ),
  ]
}

export function dshPluginChecks({ root, productRoot }) {
  const dshPlugin = productPath({ productRoot }, 'dsh-plugin')
  return [
    check('dsh-plugin-test', 'npm', ['--prefix', dshPlugin, 'test'], root),
    check('dsh-plugin-typecheck', 'npm', ['--prefix', dshPlugin, 'run', 'typecheck'], root),
    check('dsh-plugin-smoke', 'npm', ['--prefix', dshPlugin, 'run', 'smoke'], root, { NOMOUS_DSH_DIR: root }),
  ]
}

export function dshAcceptanceChecks({ root, productRoot }) {
  return [
    check(
      'dsh-acceptance',
      'npm',
      ['--prefix', productPath({ productRoot }, 'acceptance-tests'), 'run', 'test:dsh'],
      root,
      { NOMOUS_DSH_DIR: root },
      { timeout: 25 * 60 * 1000, retries: 0 },
    ),
  ]
}

export function specValidateChecks({ productRoot }) {
  return [
    check(
      'spec-validate',
      'bash',
      [productPath({ productRoot }, 'scripts/spec-validate.sh')],
      productPath({ productRoot }, '.'),
    ),
  ]
}

export function packagedChecks({ root }) {
  return [
    check(
      'unsigned-macos-arm64',
      'pnpm',
      ['run', 'package:desktop:mac:arm64:unsigned'],
      root,
      {},
      { timeout: 75 * 60 * 1000 },
    ),
  ]
}

export function registerChecks({ root, productRoot }) {
  return [
    check('register-check', 'node', ['scripts/check-nomous-fork-register.mjs', '--root', root], root),
    check(
      'baseline-sync',
      'node',
      [
        'scripts/ci/check-baseline-sync.mjs',
        '--core-root',
        root,
        '--product-root',
        productRoot ?? path.resolve(root, '../nomous-dsh'),
      ],
      root,
    ),
  ]
}

export const groups = {
  static: staticChecks,
  'core-tests': coreTestChecks,
  'typert-artifacts': typertArtifactChecks,
  'dsh-plugin': dshPluginChecks,
  'dsh-acceptance': dshAcceptanceChecks,
  'spec-validate': specValidateChecks,
  'packaged-gate': packagedChecks,
  'register-check': registerChecks,
}

export const allGroups = GATE_GROUPS

/**
 * The union of requires names from every manifest entry touched by changedFiles.
 *
 * @param {object} manifest
 * @param {string[]} changedFiles
 * @returns {string[]}
 */
export function requiredGroupsForChangedFiles(manifest, changedFiles) {
  const required = new Set()
  for (const entry of manifest.entries ?? []) {
    const patterns = [...(entry.files ?? []), ...(entry.watch ?? [])]
    if (changedFiles.some((file) => matchesAny(file, patterns))) {
      for (const group of entry.requires ?? []) required.add(group)
    }
  }
  return allGroups.filter((group) => required.has(group))
}

export function missingRequiredGroups(manifest, changedFiles, selectedGroups) {
  const selected = new Set(selectedGroups)
  return requiredGroupsForChangedFiles(manifest, changedFiles).filter((group) => !selected.has(group))
}
