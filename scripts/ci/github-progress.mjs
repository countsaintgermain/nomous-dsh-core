import { appendFileSync } from 'node:fs'

function append(line) {
  if (!process.env.GITHUB_STEP_SUMMARY) {
    console.log(line)
    return
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)
}

export function group(name) {
  console.log(`::group::${name}`)
}
export function endGroup() {
  console.log('::endgroup::')
}
export function notice(message) {
  console.log(`::notice::${message}`)
}
export function failure(message) {
  console.log(`::error::${message}`)
}
export function appendSummary(text) {
  append(text)
}
