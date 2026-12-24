/** Shared schema, gate enum, path policy, and glob compiler for the fork register. */

export const GATE_GROUPS = [
  'static',
  'core-tests',
  'typert-artifacts',
  'dsh-plugin',
  'dsh-acceptance',
  'spec-validate',
  'packaged-gate',
  'register-check',
]

export const RISKS = ['P0', 'P1', 'P2', 'P3']
export const AUTO_MERGE_VALUES = ['allow', 'deny']

/** Paths whose change is risk configuration and therefore never auto-merges. */
export const RISK_CONFIG_PATTERNS = [
  '.github/workflows/**',
  '.github/actions/**',
  'scripts/ci/**',
  'fork-changes.json',
  'FORK_CHANGES.md',
  'scripts/check-nomous-fork-register.mjs',
]

const INVALID_GLOB_CHARS = /[\[\]{}!?()\\]/

/**
 * Validate a repository-relative glob.
 *
 * @param {unknown} pattern
 * @returns {string | null} an error message, or null when valid
 */
export function validateGlob(pattern) {
  if (typeof pattern !== 'string' || pattern.length === 0) return 'glob must be a non-empty string'
  if (pattern.startsWith('/')) return 'glob must be repository-relative'
  if (pattern.includes('\\')) return 'glob must use forward slashes'
  if (INVALID_GLOB_CHARS.test(pattern)) return `glob uses unsupported syntax: ${pattern}`
  if (/\*{3,}/u.test(pattern)) return `glob has more than two adjacent stars: ${pattern}`
  const segments = pattern.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return `glob has an empty or dot path segment: ${pattern}`
  }
  for (const segment of segments) {
    if (segment.includes('**') && segment !== '**') {
      return `** must be a whole path segment: ${pattern}`
    }
  }
  return null
}

/**
 * Compile a repository-relative glob into a RegExp.
 *
 * `*` matches within one path segment and `**` matches zero or more segments.
 * A trailing `/**` also matches the prefix itself.
 *
 * @param {string} pattern
 * @returns {RegExp}
 */
export function globToRegExp(pattern) {
  const invalid = validateGlob(pattern)
  if (invalid) throw new Error(invalid)
  const segments = pattern.split('/')
  let source = '^'
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]
    if (segment === '**') {
      if (index === segments.length - 1) {
        if (source.endsWith('/')) source = source.slice(0, -1)
        source += source === '^' ? '.*' : '(?:/.*)?'
      } else {
        source += '(?:[^/]+/)*'
      }
      continue
    }
    const literal = segment
      .split('*')
      .map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&'))
      .join('[^/]*')
    source += literal
    if (index < segments.length - 1) source += '/'
  }
  return new RegExp(`${source}$`)
}

export function matchesAny(file, patterns) {
  return patterns.some((pattern) => {
    try {
      return globToRegExp(pattern).test(file)
    } catch {
      return false
    }
  })
}

export function isRiskConfigurationPath(file) {
  return matchesAny(file, RISK_CONFIG_PATTERNS)
}

const RISK_CONFIG_SAMPLES = [
  '.github/workflows/example.yml',
  '.github/actions/example/action.yml',
  'scripts/ci/example.mjs',
  'fork-changes.json',
  'FORK_CHANGES.md',
  'scripts/check-nomous-fork-register.mjs',
]

function ownsRiskConfigurationPath(patterns) {
  return patterns.some((pattern) => {
    try {
      const re = globToRegExp(pattern)
      return RISK_CONFIG_SAMPLES.some((sample) => re.test(sample))
    } catch {
      return false
    }
  })
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0)
}

function checkGlobList(value, label, errors, { allowEmpty = false } = {}) {
  if (!Array.isArray(value)) {
    errors.push(`${label} must be an array of globs`)
    return
  }
  if (!allowEmpty && value.length === 0) {
    errors.push(`${label} must not be empty`)
    return
  }
  for (const pattern of value) {
    const issue = validateGlob(pattern)
    if (issue) errors.push(`${label}: ${issue}`)
  }
}

/**
 * Validate the manifest schema and policy invariants (no filesystem access).
 *
 * @param {unknown} manifest
 * @returns {string[]} errors; empty when the manifest is valid
 */
export function validateRegisterSchema(manifest) {
  const errors = []
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return ['manifest must be a JSON object']
  }

  const baseline = manifest.baseline
  if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline)) {
    errors.push('baseline must be an object with tag, commit, and upstream')
  } else {
    if (
      typeof baseline.tag !== 'string' ||
      !/^dsh-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(baseline.tag)
    ) {
      errors.push(`baseline.tag must be a dsh-v<semver> tag, got ${JSON.stringify(baseline.tag)}`)
    }
    if (typeof baseline.commit !== 'string' || !/^[0-9a-f]{40}$/u.test(baseline.commit)) {
      errors.push(`baseline.commit must be a 40-character lowercase commit hash, got ${JSON.stringify(baseline.commit)}`)
    }
    if (typeof baseline.upstream !== 'string' || baseline.upstream.length === 0) {
      errors.push('baseline.upstream must be a non-empty URL')
    }
  }

  checkGlobList(manifest.globalWatch, 'globalWatch', errors)
  if (manifest.localOnly !== undefined && !isStringArray(manifest.localOnly)) {
    errors.push('localOnly must be an array of non-empty strings')
  }

  if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    errors.push('entries must be a non-empty array')
    return errors
  }

  const ids = new Set()
  for (const [index, entry] of manifest.entries.entries()) {
    const id = entry?.id ?? `entries[${index}]`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${id}: entry must be an object`)
      continue
    }
    if (typeof entry.id !== 'string' || !/^FC-\d{3}$/u.test(entry.id)) {
      errors.push(`${id}: id must match FC-NNN`)
    } else if (ids.has(entry.id)) {
      errors.push(`${id}: duplicate entry id`)
    } else {
      ids.add(entry.id)
    }
    if (typeof entry.title !== 'string' || entry.title.trim().length === 0) {
      errors.push(`${id}: title must be a non-empty string`)
    }
    if (!RISKS.includes(entry.risk)) {
      errors.push(`${id}: risk must be one of ${RISKS.join(', ')}`)
    }
    checkGlobList(entry.watch, `${id} watch`, errors, { allowEmpty: true })
    if (!isStringArray(entry.owners) || entry.owners.length === 0) {
      errors.push(`${id}: owners must be a non-empty array of strings`)
    }
    if (!isStringArray(entry.requires) || entry.requires.length === 0) {
      errors.push(`${id}: requires must be a non-empty array of gate names`)
    } else {
      if (new Set(entry.requires).size !== entry.requires.length) {
        errors.push(`${id}: requires must not repeat a gate name`)
      }
      for (const gate of entry.requires) {
        if (!GATE_GROUPS.includes(gate)) {
          errors.push(`${id}: unknown required gate ${JSON.stringify(gate)}`)
        }
      }
    }
    if (!AUTO_MERGE_VALUES.includes(entry.auto_merge)) {
      errors.push(`${id}: auto_merge must be allow or deny`)
    }
    checkGlobList(entry.files, `${id} files`, errors)
    if (entry.commits !== undefined && !isStringArray(entry.commits)) {
      errors.push(`${id}: commits must be an array of non-empty strings`)
    }
    if (entry.tests !== undefined && !isStringArray(entry.tests)) {
      errors.push(`${id}: tests must be an array of non-empty strings`)
    }

    if (entry.risk === 'P0' && entry.auto_merge !== 'deny') {
      errors.push(`${id}: P0 entries must set auto_merge to deny`)
    }
    if (entry.auto_merge === 'allow' && Array.isArray(entry.files) && ownsRiskConfigurationPath(entry.files)) {
      errors.push(`${id}: an entry that owns workflow or risk-configuration paths must deny auto_merge`)
    }
  }
  return errors
}
