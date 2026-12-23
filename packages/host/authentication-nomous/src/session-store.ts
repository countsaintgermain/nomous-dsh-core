/** Owner-only local session persistence for the Nomous Supabase boundary. */
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const STORE_VERSION = 1
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** Server-side Supabase session state kept beside its opaque local cookie token. */
export interface StoredSession {
  readonly email: string
  readonly accessToken: string
  readonly refreshToken: string
  readonly supabaseExpiresAt: number | null
  readonly localExpiresAt: number
  readonly createdAt: number
}

interface SessionFile {
  version: 1
  sessions: Record<string, StoredSession>
}

/** Hash the opaque browser token; only digests are persisted. */
export function sessionKey(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/**
 * Owner-only JSON session store keyed by the SHA-256 digest of the opaque cookie token.
 * Writes atomically and never persists the raw token.
 */
export class LocalSessionStore {
  private loaded = false
  private sessions: Record<string, StoredSession> = {}

  /**
   * @param file - absolute path of the session JSON file.
   * @param ttlMs - local session lifetime in milliseconds.
   */
  constructor(
    readonly file: string,
    private readonly ttlMs: number = DEFAULT_SESSION_TTL_MS,
  ) {}

  /** Create a bounded local session and return its raw cookie token. */
  create(input: {
    email: string
    accessToken: string
    refreshToken: string
    supabaseExpiresAt?: number | null
  }): { token: string; key: string; session: StoredSession } {
    this.load()
    this.prune()
    const token = randomBytes(32).toString('base64url')
    const key = sessionKey(token)
    const now = Date.now()
    const session: StoredSession = {
      email: input.email,
      accessToken: input.accessToken,
      refreshToken: input.refreshToken,
      supabaseExpiresAt: input.supabaseExpiresAt ?? null,
      localExpiresAt: now + this.ttlMs,
      createdAt: now,
    }
    this.sessions[key] = session
    this.save()
    return { token, key, session }
  }

  /** Resolve an unexpired token; expired records are removed. */
  resolve(token: string): { key: string; session: StoredSession } | undefined {
    if (token.length === 0 || token.length > 512) return undefined
    this.load()
    const key = sessionKey(token)
    const session = this.sessions[key]
    if (session === undefined) return undefined
    if (session.localExpiresAt <= Date.now()) {
      Reflect.deleteProperty(this.sessions, key)
      this.save()
      return undefined
    }
    return { key, session }
  }

  /** Revoke one token, returning whether an entry existed. */
  revoke(token: string): boolean {
    this.load()
    const key = sessionKey(token)
    if (!(key in this.sessions)) return false
    Reflect.deleteProperty(this.sessions, key)
    this.save()
    return true
  }

  /** Replace an expired session's local lifetime in tests and recovery flows. */
  expireAll(): void {
    this.load()
    const now = Date.now() - 1
    for (const key of Object.keys(this.sessions)) {
      const session = this.sessions[key]
      if (session !== undefined) this.sessions[key] = { ...session, localExpiresAt: now }
    }
    this.save()
  }

  private load(): void {
    if (this.loaded) return
    this.loaded = true
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as unknown
      if (typeof parsed === 'object' && parsed !== null && 'version' in parsed
        && parsed.version === STORE_VERSION && 'sessions' in parsed
        && typeof parsed.sessions === 'object' && parsed.sessions !== null && !Array.isArray(parsed.sessions)) {
        for (const [key, value] of Object.entries(parsed.sessions as Record<string, unknown>)) {
          if (!/^[0-9a-f]{64}$/u.test(key) || !isStoredSession(value)) continue
          this.sessions[key] = value
        }
      }
    } catch {
      // A missing or malformed store starts empty; malformed records never admit a request.
    }
  }

  private prune(): void {
    const now = Date.now()
    for (const [key, session] of Object.entries(this.sessions)) {
      if (session.localExpiresAt <= now) Reflect.deleteProperty(this.sessions, key)
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    try { chmodSync(dirname(this.file), 0o700) } catch { /* Best-effort directory mode on unsupported filesystems. */ }
    const payload: SessionFile = { version: STORE_VERSION, sessions: this.sessions }
    const temporary = `${this.file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
    writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
    try { chmodSync(temporary, 0o600) } catch { /* Best-effort file mode on unsupported filesystems. */ }
    renameSync(temporary, this.file)
    try { chmodSync(this.file, 0o600) } catch { /* Best-effort file mode on unsupported filesystems. */ }
  }
}

function isStoredSession(value: unknown): value is StoredSession {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.email === 'string'
    && typeof record.accessToken === 'string'
    && typeof record.refreshToken === 'string'
    && (record.supabaseExpiresAt === null || typeof record.supabaseExpiresAt === 'number')
    && typeof record.localExpiresAt === 'number'
    && typeof record.createdAt === 'number'
}

/** Resolve the local session file path under DSH_HOME. */
export function defaultSessionStorePath(dshHome: string): string {
  return `${dshHome}/nomous-auth/sessions.json`
}

/** Resolve the owner-only local API credential file path under DSH_HOME. */
export function defaultLocalCredentialPath(dshHome: string): string {
  return `${dshHome}/nomous-auth/local-credential`
}

/** Ensure the owner-only Basic-auth local credential exists and return its value. */
export function ensureLocalCredential(file: string): string {
  if (existsSync(file)) {
    try {
      const existing = readFileSync(file, 'utf8').trim()
      if (/^[A-Za-z0-9_-]{32,}$/u.test(existing)) {
        chmodSync(file, 0o600)
        return existing
      }
    } catch { /* Regenerate unreadable or malformed credential material. */ }
  }
  const created = randomBytes(32).toString('base64url')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  try { chmodSync(dirname(file), 0o700) } catch { /* Best-effort directory mode. */ }
  writeFileSync(file, `${created}\n`, { mode: 0o600 })
  try { chmodSync(file, 0o600) } catch { /* Best-effort file mode. */ }
  return created
}
