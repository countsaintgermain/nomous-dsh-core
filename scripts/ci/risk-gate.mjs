#!/usr/bin/env node
/** Fail the approval gate when a P0 or an open agent concern lacks its label. */

function parseArgs(argv) {
  const options = { risk: null, labels: [], agentVerdict: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--risk') options.risk = argv[++index]
    else if (arg === '--labels') options.labels = (argv[++index] ?? '').split(',').filter(Boolean)
    else if (arg === '--agent-verdict') options.agentVerdict = argv[++index]
    else throw new Error(`unknown argument ${arg}`)
  }
  if (!options.risk) throw new Error('--risk is required')
  return options
}

export function riskGate({ risk, labels = [], agentVerdict = null }) {
  const reasons = []
  if (risk === 'P0' && !labels.includes('p0-approved')) reasons.push('P0 requires p0-approved')
  if ((agentVerdict === 'concerns' || agentVerdict === 'unavailable') && !labels.includes('agent-reviewed')) {
    reasons.push('agent review requires agent-reviewed')
  }
  return { pass: reasons.length === 0, reasons }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const result = riskGate(parseArgs(process.argv.slice(2)))
    console.log(JSON.stringify(result, null, 2))
    process.exit(result.pass ? 0 : 1)
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
}
