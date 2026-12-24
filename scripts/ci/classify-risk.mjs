import { isRiskConfigurationPath, matchesAny, RISK_CONFIG_PATTERNS } from './lib/register-schema.mjs'

const RISKS = ['P0', 'P1', 'P2', 'P3']

function rank(risk) {
  const index = RISKS.indexOf(risk)
  return index === -1 ? 1 : index
}

function highest(left, right) {
  return rank(left) <= rank(right) ? left : right
}

export function classifyRisk({
  changedFiles = [],
  entries = [],
  globalWatch = [],
  conflicts = [],
  agentRisk = null,
  maxFiles = 500,
  preRelease = false,
} = {}) {
  const reasons = []
  let risk = 'P3'
  let autoMerge = 'allow'
  const raise = (next, reason) => {
    risk = highest(risk, next)
    reasons.push(reason)
    if (risk === 'P0') autoMerge = 'deny'
  }

  const workflowFiles = changedFiles.filter((file) => isRiskConfigurationPath(file))
  if (workflowFiles.length > 0) raise('P0', { type: 'workflow', files: workflowFiles })
  if (conflicts.length > 0) raise('P0', { type: 'conflict', files: conflicts })
  if (changedFiles.length > maxFiles) raise('P0', { type: 'oversized', count: changedFiles.length, maxFiles })
  if (preRelease) raise('P0', { type: 'pre-release' })

  for (const entry of entries) {
    const patterns = [...(entry.files ?? []), ...(entry.watch ?? [])]
    const touched = changedFiles.filter((file) => matchesAny(file, patterns))
    if (touched.length === 0) continue
    raise(entry.risk, { type: 'fork-change', id: entry.id, risk: entry.risk, files: touched })
    if (entry.auto_merge === 'deny') autoMerge = 'deny'
  }

  const globalFiles = changedFiles.filter((file) => matchesAny(file, globalWatch))
  if (globalFiles.length > 0) raise('P1', { type: 'global-watch', files: globalFiles })

  const knownPatterns = [
    ...new Set([
      ...entries.flatMap((entry) => [...(entry.files ?? []), ...(entry.watch ?? [])]),
      ...globalWatch,
      ...RISK_CONFIG_PATTERNS,
    ]),
  ]
  const unknownFiles = changedFiles.filter((file) => !matchesAny(file, knownPatterns))
  if (unknownFiles.length > 0) raise('P1', { type: 'unknown-core-path', files: unknownFiles })

  if (agentRisk) {
    const next = highest(risk, agentRisk)
    if (next !== risk) {
      risk = next
      reasons.push({ type: 'agent', risk: agentRisk })
    }
    if (agentRisk === 'P0') autoMerge = 'deny'
  }

  if (risk === 'P0') autoMerge = 'deny'
  return { risk, autoMerge, reasons }
}

export function applyAutoMergePolicy({ classification, autoMergeEnabled = false }) {
  if (classification.risk === 'P0' || classification.autoMerge === 'deny') {
    return { ...classification, autoMerge: 'deny' }
  }
  if (autoMergeEnabled !== true) return { ...classification, autoMerge: 'deny' }
  return classification
}
