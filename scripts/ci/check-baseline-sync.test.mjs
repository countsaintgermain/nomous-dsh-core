import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { checkBaselineSync } from './check-baseline-sync.mjs'
import { commitAll, createGitRepo, writeFiles } from './test-helpers.mjs'

const TAG = 'dsh-v0.3.0-rc.4'
const VERSION = '0.3.0-rc.4'
const COMMIT = '22a53e17f6b4c38096bfa655da76c46f2f9887b3'

function fixture() {
  const coreRoot = createGitRepo()
  const productRoot = createGitRepo()
  writeFiles(coreRoot, {
    'fork-changes.json': `${JSON.stringify({
      baseline: { tag: TAG, commit: COMMIT, upstream: 'https://example.invalid/upstream.git' },
      globalWatch: ['packages/**'],
      entries: [],
    }, null, 2)}\n`,
    'package.json': `${JSON.stringify({ name: '@deepseek-ai/dsh-root', version: VERSION })}\n`,
    'NOMOUS.md': `# Nomous\n\n**Baseline:** \`${TAG}\` (\`${COMMIT}\`).\n`,
    'FORK_CHANGES.md': `# Fork changes\n\n**Baseline:** \`${TAG}\` (\`${COMMIT}\`).\n`,
    'scripts/check-nomous-fork-register.mjs': '// reads fork-changes.json\n',
    'packages/client/ui-brand-official/src/client/NomousAbout.tsx':
      'const version = process.env.DSH_CLIENT_VERSION ?? \'unknown\'\nconst baselineTag = `dsh-v${version}`\n',
  })
  commitAll(coreRoot, 'core fixture')

  writeFiles(productRoot, {
    'dsh-plugin/package.json': `${JSON.stringify({
      name: '@nomous/case-workspace-dsh',
      version: '0.1.0',
      engines: { dsh: VERSION },
      peerDependencies: { '@deepseek-ai/dsh-agent': VERSION },
      devDependencies: { '@deepseek-ai/dsh-agent': VERSION },
    }, null, 2)}\n`,
    'dsh-plugin/package-lock.json': `${JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { engines: { dsh: VERSION }, peerDependencies: { '@deepseek-ai/dsh-agent': VERSION } },
        'node_modules/@deepseek-ai/dsh-agent': { version: VERSION },
      },
    }, null, 2)}\n`,
    'dsh-plugin/README.md': `- DSH baseline: \`${VERSION}\` (\`${TAG}\`)\n`,
    'dsh-plugin/DSH-PORT.md': `- DSH baseline: \`${VERSION}\` (\`${TAG}\`, commit \`${COMMIT}\`)\n`,
    'TEST-PLAN.md': `- DSH upstream: \`${TAG}\`, commit \`${COMMIT}\`, \`${VERSION}\`\n`,
    'dsh-plugin/scripts/check-boundary.mjs': 'const dsh = manifest.engines?.dsh\n',
    'dsh-plugin/scripts/smoke.mjs': 'const dsh = pluginManifest.engines?.dsh\n',
    'acceptance-tests/step-definitions/dsh-nomous-shell.js':
      `// ${TAG} ${COMMIT} fork-changes.json\n`,
    'openspec/changes/nomous-dsh-port/specs/dsh-nomous-shell/spec.md':
      `DSH ${VERSION} (${TAG}, ${COMMIT}).\n`,
  })
  commitAll(productRoot, 'product fixture')
  return { coreRoot, productRoot }
}

test('the baseline consistency check passes when every copy agrees', () => {
  const { coreRoot, productRoot } = fixture()
  assert.deepEqual(checkBaselineSync({ coreRoot, productRoot }).errors, [])
})

test('a stale document baseline line is named by the consistency check', () => {
  const { coreRoot, productRoot } = fixture()
  fs.writeFileSync(path.join(coreRoot, 'NOMOUS.md'), '# Nomous\n\n**Baseline:** `dsh-v0.3.0-rc.3`.\n')
  const errors = checkBaselineSync({ coreRoot, productRoot }).errors.join('\n')
  assert.match(errors, /NOMOUS\.md: expected baseline tag "dsh-v0\.3\.0-rc\.4"/u)
})

test('a stale dsh peer pin is named by the consistency check', () => {
  const { coreRoot, productRoot } = fixture()
  const file = path.join(productRoot, 'dsh-plugin/package.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  manifest.peerDependencies['@deepseek-ai/dsh-agent'] = '0.3.0-rc.3'
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)
  const errors = checkBaselineSync({ coreRoot, productRoot }).errors.join('\n')
  assert.match(errors, /dsh-plugin\/package\.json peerDependencies\.@deepseek-ai\/dsh-agent: expected 0\.3\.0-rc\.4/u)
})

test('a root package version drift is named by the consistency check', () => {
  const { coreRoot, productRoot } = fixture()
  fs.writeFileSync(path.join(coreRoot, 'package.json'), `${JSON.stringify({ name: '@deepseek-ai/dsh-root', version: '0.3.0-rc.3' })}\n`)
  const errors = checkBaselineSync({ coreRoot, productRoot }).errors.join('\n')
  assert.match(errors, /package\.json: expected version 0\.3\.0-rc\.4/u)
})
