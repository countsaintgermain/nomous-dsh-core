import fs from 'node:fs'
import path from 'node:path'

export function writeArtifact({ root, name, value }) {
  const directory = path.join(root, '.ci-artifacts')
  fs.mkdirSync(directory, { recursive: true })
  const file = path.join(directory, `${name}.json`)
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
  return { path: file }
}

export function createManifest({
  baseline,
  upstreamTag,
  forkCommit,
  productCommit = null,
  risk,
  checks,
  agentReport = null,
}) {
  return {
    baseline,
    upstreamTag,
    forkCommit,
    productCommit,
    risk,
    checks,
    agentReport,
  }
}

export function writeManifest({ root, manifest }) {
  return writeArtifact({ root, name: 'manifest', value: manifest })
}
