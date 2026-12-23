/** Server-side Supabase Auth BFF calls; tokens never cross into browser payloads. */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Resolved Supabase deployment settings. */
export interface SupabaseConfig {
  readonly url: string
  readonly anonKey: string
}

/** Verified Supabase session returned by the host-side exchange. */
export interface SupabaseSessionResult {
  readonly email: string
  readonly accessToken: string
  readonly refreshToken: string
  readonly supabaseExpiresAt: number | null
}

/** Expected outcome for a refused Supabase call without leaking provider details. */
export type SupabaseFailureCode = 'invalid_credentials' | 'invalid_callback' | 'rate_limit' | 'supabase_unavailable'

/** Result of one server-to-server Supabase operation. */
export type SupabaseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: SupabaseFailureCode }

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Decode a JWT payload for email/expiry claims when the provider omits a user object. */
function jwtClaims(token: string): Record<string, unknown> {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[1] === undefined) return {}
  try {
    const parsed = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as unknown
    return recordOf(parsed) ?? {}
  } catch {
    return {}
  }
}

function sessionFromPayload(payload: Record<string, unknown>, fallbackEmail?: string): SupabaseSessionResult | undefined {
  const accessToken = stringOf(payload.access_token)
  const refreshToken = stringOf(payload.refresh_token)
  if (accessToken === undefined || refreshToken === undefined) return undefined
  const user = recordOf(payload.user)
  const claims = jwtClaims(accessToken)
  const email = stringOf(user?.email) ?? stringOf(claims.email) ?? fallbackEmail
  if (email === undefined) return undefined
  const expiresAt = typeof payload.expires_at === 'number'
    ? payload.expires_at * 1000
    : typeof payload.expires_in === 'number'
      ? Date.now() + payload.expires_in * 1000
      : typeof claims.exp === 'number'
        ? claims.exp * 1000
        : null
  return { email, accessToken, refreshToken, supabaseExpiresAt: expiresAt }
}

function headers(anonKey: string, bearer?: string): Record<string, string> {
  return {
    apikey: anonKey,
    authorization: `Bearer ${bearer ?? anonKey}`,
    'content-type': 'application/json',
  }
}

async function requestJson(
  url: string,
  init: RequestInit,
): Promise<{ status: number; ok: boolean; body: Record<string, unknown> } | undefined> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) })
    let body: Record<string, unknown> = {}
    try {
      const parsed = await response.json() as unknown
      body = recordOf(parsed) ?? {}
    } catch {
      body = {}
    }
    return { status: response.status, ok: response.ok, body }
  } catch {
    return undefined
  }
}

const URL_ENV_NAMES = ['NOMOUS_SUPABASE_URL', 'VITE_SUPABASE_URL', 'SUPABASE_URL'] as const
const KEY_ENV_NAMES = ['NOMOUS_SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY'] as const

function firstEnv(env: NodeJS.ProcessEnv, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim()
    if (value !== undefined && value.length > 0) return value
  }
  return undefined
}

function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line.length === 0 || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(line)
    if (match?.[1] === undefined || match[2] === undefined) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    values[match[1]] = value
  }
  return values
}

function envFileCandidates(env: NodeJS.ProcessEnv): string[] {
  const candidates: string[] = []
  if (env.NOMOUS_SUPABASE_ENV_FILE !== undefined && env.NOMOUS_SUPABASE_ENV_FILE.trim() !== '') {
    candidates.push(resolve(env.NOMOUS_SUPABASE_ENV_FILE))
  }
  const cwd = process.cwd()
  candidates.push(resolve(cwd, '.env.local'))
  if (env.DSH_HOME !== undefined && env.DSH_HOME.trim() !== '') {
    candidates.push(resolve(env.DSH_HOME, '.env.local'))
  }
  if (env.NOMOUS_OPENCODE_DIR !== undefined && env.NOMOUS_OPENCODE_DIR.trim() !== '') {
    candidates.push(resolve(env.NOMOUS_OPENCODE_DIR, 'packages/cli/.env.local'))
  }
  // Developer default: the sibling nomous-opencode checkout holds the product
  // Supabase project configuration in packages/cli/.env.local.
  candidates.push(resolve(cwd, '../nomous-opencode/packages/cli/.env.local'))
  candidates.push(resolve(cwd, '../../nomous-opencode/packages/cli/.env.local'))
  return [...new Set(candidates)]
}

/**
 * Resolve Supabase settings from explicit config, documented environment
 * names, or the OpenCode-compatible `.env.local` configuration search.
 */
export function resolveSupabaseConfig(
  env: NodeJS.ProcessEnv,
  urlOverride?: string,
  anonKeyOverride?: string,
): SupabaseConfig | undefined {
  let url = (urlOverride?.trim() || firstEnv(env, URL_ENV_NAMES) || '').replace(/\/+$/u, '')
  let anonKey = anonKeyOverride?.trim() || firstEnv(env, KEY_ENV_NAMES) || ''
  if (url.length === 0 || anonKey.length === 0) {
    for (const file of envFileCandidates(env)) {
      if (!existsSync(file)) continue
      try {
        const parsed = parseEnvFile(readFileSync(file, 'utf8'))
        if (url.length === 0) url = (firstEnv(parsed, URL_ENV_NAMES) ?? '').replace(/\/+$/u, '')
        if (anonKey.length === 0) anonKey = firstEnv(parsed, KEY_ENV_NAMES) ?? ''
      } catch {
        // Unreadable optional files are ignored; explicit env still applies.
      }
      if (url.length > 0 && anonKey.length > 0) break
    }
  }
  if (url.length === 0 || anonKey.length === 0) return undefined
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    url = parsed.toString().replace(/\/+$/u, '')
  } catch {
    return undefined
  }
  return { url, anonKey }
}

/** Verify an email/password pair through Supabase's password grant. */
export async function signInWithPassword(
  config: SupabaseConfig | undefined,
  email: string,
  password: string,
): Promise<SupabaseResult<SupabaseSessionResult>> {
  if (config === undefined) return { ok: false, code: 'supabase_unavailable' }
  const response = await requestJson(`${config.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: headers(config.anonKey),
    body: JSON.stringify({ email, password }),
  })
  if (response === undefined) return { ok: false, code: 'supabase_unavailable' }
  if (response.status === 429) return { ok: false, code: 'rate_limit' }
  if (response.status >= 500) return { ok: false, code: 'supabase_unavailable' }
  if (!response.ok) return { ok: false, code: 'invalid_credentials' }
  const session = sessionFromPayload(response.body, email)
  return session === undefined ? { ok: false, code: 'invalid_credentials' } : { ok: true, value: session }
}

/** Exchange a Google OAuth PKCE authorization code for a verified session. */
export async function exchangePkceCode(
  config: SupabaseConfig | undefined,
  authCode: string,
  codeVerifier: string,
): Promise<SupabaseResult<SupabaseSessionResult>> {
  if (config === undefined) return { ok: false, code: 'supabase_unavailable' }
  const response = await requestJson(`${config.url}/auth/v1/token?grant_type=pkce`, {
    method: 'POST',
    headers: headers(config.anonKey),
    body: JSON.stringify({ auth_code: authCode, code_verifier: codeVerifier }),
  })
  if (response === undefined) return { ok: false, code: 'supabase_unavailable' }
  if (response.status === 429) return { ok: false, code: 'rate_limit' }
  if (response.status >= 500) return { ok: false, code: 'supabase_unavailable' }
  if (!response.ok) return { ok: false, code: 'invalid_callback' }
  const session = sessionFromPayload(response.body)
  return session === undefined ? { ok: false, code: 'invalid_callback' } : { ok: true, value: session }
}

/** Ask Supabase to send a neutral password-recovery link. */
export async function requestPasswordReset(
  config: SupabaseConfig | undefined,
  email: string,
  redirectTo: string,
): Promise<SupabaseResult<void>> {
  if (config === undefined) return { ok: false, code: 'supabase_unavailable' }
  const response = await requestJson(`${config.url}/auth/v1/recover`, {
    method: 'POST',
    headers: headers(config.anonKey),
    body: JSON.stringify({ email, redirect_to: redirectTo }),
  })
  if (response === undefined) return { ok: false, code: 'supabase_unavailable' }
  if (response.status === 429) return { ok: false, code: 'rate_limit' }
  if (!response.ok) return { ok: false, code: 'supabase_unavailable' }
  return { ok: true, value: undefined }
}

/** Verify a recovery access token and update the account password. */
export async function completePasswordRecovery(
  config: SupabaseConfig | undefined,
  accessToken: string,
  newPassword: string,
): Promise<SupabaseResult<SupabaseSessionResult>> {
  if (config === undefined) return { ok: false, code: 'supabase_unavailable' }
  const userResponse = await requestJson(`${config.url}/auth/v1/user`, {
    method: 'GET',
    headers: headers(config.anonKey, accessToken),
  })
  if (userResponse === undefined) return { ok: false, code: 'supabase_unavailable' }
  if (userResponse.status >= 500) return { ok: false, code: 'supabase_unavailable' }
  if (!userResponse.ok) return { ok: false, code: 'invalid_callback' }
  const email = stringOf(userResponse.body.email) ?? stringOf(jwtClaims(accessToken).email)
  if (email === undefined) return { ok: false, code: 'invalid_callback' }
  const updateResponse = await requestJson(`${config.url}/auth/v1/user`, {
    method: 'PUT',
    headers: headers(config.anonKey, accessToken),
    body: JSON.stringify({ password: newPassword }),
  })
  if (updateResponse === undefined) return { ok: false, code: 'supabase_unavailable' }
  if (updateResponse.status >= 500) return { ok: false, code: 'supabase_unavailable' }
  if (!updateResponse.ok) return { ok: false, code: 'invalid_callback' }
  return {
    ok: true,
    value: {
      email,
      accessToken,
      refreshToken: '',
      supabaseExpiresAt: typeof jwtClaims(accessToken).exp === 'number' ? (jwtClaims(accessToken).exp as number) * 1000 : null,
    },
  }
}
