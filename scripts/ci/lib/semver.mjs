const TAG_RE = /^dsh-v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u

export function parseDshTag(tag) {
  if (typeof tag !== 'string') return null
  const match = TAG_RE.exec(tag)
  if (!match) return null
  return {
    tag,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareIdentifiers(left, right) {
  const leftNumeric = /^\d+$/u.test(left)
  const rightNumeric = /^\d+$/u.test(right)
  if (leftNumeric && rightNumeric) return Number(left) - Number(right)
  if (leftNumeric) return -1
  if (rightNumeric) return 1
  return left < right ? -1 : left > right ? 1 : 0
}

export function compareVersions(leftTag, rightTag) {
  const left = parseDshTag(leftTag)
  const right = parseDshTag(rightTag)
  if (!left || !right) throw new Error(`not a DSH version tag: ${leftTag} / ${rightTag}`)
  for (const field of ['major', 'minor', 'patch']) {
    if (left[field] !== right[field]) return left[field] - right[field]
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0
  if (left.prerelease.length === 0) return 1
  if (right.prerelease.length === 0) return -1
  const count = Math.max(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < count; index += 1) {
    const a = left.prerelease[index]
    const b = right.prerelease[index]
    if (a === undefined) return -1
    if (b === undefined) return 1
    const compared = compareIdentifiers(a, b)
    if (compared !== 0) return compared
  }
  return 0
}

export function isDshPrerelease(tag) {
  const parsed = parseDshTag(tag)
  return parsed !== null && parsed.prerelease.length > 0
}

export function isMergeCandidateTag(tag) {
  const parsed = parseDshTag(tag)
  if (parsed === null) return false
  return parsed.prerelease.length === 0 || parsed.prerelease[0] === 'rc'
}
