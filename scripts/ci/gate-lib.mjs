import { spawn } from 'node:child_process'

const OUTPUT_TAIL_BYTES = 256 * 1024
const DEFAULT_TEST_TIMEOUT_MS = '90000'

function appendTail(current, chunk) {
  const next = current + chunk
  return next.length > OUTPUT_TAIL_BYTES ? next.slice(-OUTPUT_TAIL_BYTES) : next
}

export function runCommand({ name, command, args = [], cwd, env = {}, timeout = 30 * 60 * 1000, stream = true }) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let timedOut = false
    let stdout = ''
    let stderr = ''
    let timer
    const child = spawn(command, args, {
      cwd,
      env: { DSH_COVERAGE_TEST_TIMEOUT_MS: DEFAULT_TEST_TIMEOUT_MS, ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ name, durationMs: Date.now() - started, ...result })
    }
    timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 5_000).unref()
    }, timeout)
    child.stdout.on('data', (chunk) => {
      if (stream) process.stdout.write(chunk)
      stdout = appendTail(stdout, chunk.toString())
    })
    child.stderr.on('data', (chunk) => {
      if (stream) process.stderr.write(chunk)
      stderr = appendTail(stderr, chunk.toString())
    })
    child.once('error', (error) => {
      finish({ status: 'fail', exitCode: null, signal: null, timedOut, stdout, stderr: `${stderr}${error.message}\n` })
    })
    child.once('close', (code, signal) => {
      finish({ status: code === 0 ? 'pass' : 'fail', exitCode: code, signal, timedOut, stdout, stderr })
    })
  })
}

export async function runChecks({ checks, run = runCommand, retries = 1, onStart, onResult }) {
  const results = []
  for (const check of checks) {
    onStart?.(check)
    let result
    let attempts = 0
    const retryLimit = check.retries ?? retries
    do {
      result = await run(check)
      attempts += 1
    } while (result.status !== 'pass' && attempts <= retryLimit)
    const final = { ...result, attempts }
    onResult?.(final)
    results.push(final)
  }
  return { status: results.every((result) => result.status === 'pass') ? 'pass' : 'fail', checks: results }
}
