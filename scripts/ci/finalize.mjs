#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

/** Report the evidence files of the last local run. */
const root = path.resolve(process.argv[2] ?? process.cwd())
const manifestFile = path.join(root, '.ci-artifacts', 'manifest.json')
if (!fs.existsSync(manifestFile)) {
  console.error(`no local artifacts at ${manifestFile}; run the local pipeline first`)
  process.exit(1)
}
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
console.log(
  JSON.stringify(
    {
      baseline: manifest.baseline,
      upstreamTag: manifest.upstreamTag,
      risk: manifest.risk,
      checks: (manifest.checks ?? []).map((check) => ({ name: check.name, status: check.status })),
    },
    null,
    2,
  ),
)
