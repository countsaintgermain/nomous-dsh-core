/** Nomous Supabase session boundary: Connection authentication provider and public BFF routes. */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { AUTH_SCRIPT, loginPage, resetPasswordPage } from './pages.ts'
import { LocalSessionStore, defaultLocalCredentialPath, defaultSessionStorePath, ensureLocalCredential, sessionKey } from './session-store.ts'
import {
  completePasswordRecovery,
  exchangePkceCode,
  requestPasswordReset,
  resolveSupabaseConfig,
  signInWithPassword,
  type SupabaseConfig,
  type SupabaseFailureCode,
} from './supabase.ts'

/** Stable plugin name. */
export const name = 'host-authentication-nomous'
/** Connection owns Peers and the credential verifier registry; WebServer owns public routes. */
export const inject = ['connection', 'connection.authentication'] as const

/** Deployment inputs; paths and Supabase credentials can come from the profile expressions. */
export interface Config {
  readonly sessionStorePath?: string
  readonly localCredentialPath?: string
  readonly supabaseUrl?: string
  readonly supabaseAnonKey?: string
  readonly sessionTtlMs?: number
}

const COOKIE_NAME = 'nomous_session'
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_BODY_BYTES = 1024 * 1024
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000

interface PendingOAuthState {
  readonly verifier: string
  readonly expiresAt: number
}

function dshHome(): string {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

function header(headers: IncomingMessage['headers'], name: string): string | undefined {
  const value = headers[name]
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value[0]
  return undefined
}

function readCookie(headers: IncomingMessage['headers'], cookieName = COOKIE_NAME): string | undefined {
  const raw = header(headers, 'cookie')
  if (raw === undefined) return undefined
  let value: string | undefined
  for (const part of raw.split(';')) {
    const equals = part.indexOf('=')
    if (equals < 0) continue
    if (part.slice(0, equals).trim() !== cookieName) continue
    if (value !== undefined) return undefined
    value = part.slice(equals + 1).trim()
  }
  return value === undefined || value.length === 0 ? undefined : value
}

function readBasic(headers: IncomingMessage['headers']): string | undefined {
  const authorization = header(headers, 'authorization')
  if (authorization === undefined) return undefined
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/u.exec(authorization.trim())
  if (match?.[1] === undefined) return undefined
  let decoded: string
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8')
  } catch {
    return undefined
  }
  const colon = decoded.indexOf(':')
  if (colon < 0) return undefined
  const username = decoded.slice(0, colon)
  const password = decoded.slice(colon + 1)
  if (username !== 'nomous' || password.length === 0) return undefined
  return password
}

function passwordMatches(actual: string, expected: string): boolean {
  const left = Buffer.from(actual, 'utf8')
  const right = Buffer.from(expected, 'utf8')
  return left.length === right.length && timingSafeEqual(left, right)
}

function secureCookies(protocol: 'http:' | 'https:'): boolean {
  return protocol === 'https:'
}

function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}${secure ? '; Secure' : ''}`
}

function clearedSessionCookie(secure: boolean): string {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`
}

function jsonResponse(
  response: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string | readonly string[]> = {},
): void {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body)),
    ...extraHeaders,
  })
  response.end(body)
}

function htmlResponse(response: ServerResponse, status: number, html: string, requestMethod?: string): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(html)),
  })
  response.end(requestMethod === 'HEAD' ? undefined : html)
}

function redirectResponse(response: ServerResponse, location: string, extraHeaders: Record<string, string | readonly string[]> = {}): void {
  response.writeHead(302, {
    location,
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  response.end()
}

function textError(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  response.end(text)
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of request) {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk as Buffer
    total += bytes.length
    if (total > MAX_BODY_BYTES) return undefined
    chunks.push(bytes)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  const contentType = header(request.headers, 'content-type') ?? ''
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text).entries())
  }
  try {
    const parsed = JSON.parse(text) as unknown
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

function stringField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  return typeof value === 'string' ? value : undefined
}

function wantsHtml(request: IncomingMessage, body?: Record<string, unknown>): boolean {
  void body
  const contentType = header(request.headers, 'content-type') ?? ''
  if (contentType.includes('application/x-www-form-urlencoded')) return true
  const accept = header(request.headers, 'accept') ?? ''
  return accept.includes('text/html') && !accept.includes('application/json')
}

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  invalid_credentials: 'Nieprawidłowy e-mail lub hasło.',
  cancelled: 'Logowanie przez Google zostało anulowane.',
  invalid_callback: 'Link logowania jest nieprawidłowy lub wygasł.',
  rate_limit: 'Zbyt wiele prób. Spróbuj ponownie wkrótce.',
  supabase_unavailable: 'Usługa logowania jest chwilowo niedostępna.',
  cross_origin: 'Żądanie zostało odrzucone.',
}

/**
 * Register the Nomous authentication provider and public `/auth/*` routes.
 * @param ctx - plugin scope owning the provider and route registrations.
 * @param config - resolved paths and Supabase credentials.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const home = dshHome()
  const sessionStore = new LocalSessionStore(
    config.sessionStorePath ?? defaultSessionStorePath(home),
    config.sessionTtlMs ?? (Number(process.env.NOMOUS_SESSION_TTL_MS) > 0 ? Number(process.env.NOMOUS_SESSION_TTL_MS) : 30 * DAY_MS),
  )
  const localCredential = ensureLocalCredential(config.localCredentialPath ?? defaultLocalCredentialPath(home))
  const supabase: SupabaseConfig | undefined = resolveSupabaseConfig(process.env, config.supabaseUrl, config.supabaseAnonKey)
  if (supabase === undefined) {
    ctx.logger.warn('Nomous auth: Supabase is not configured; set NOMOUS_SUPABASE_URL/VITE_SUPABASE_URL and NOMOUS_SUPABASE_ANON_KEY/VITE_SUPABASE_ANON_KEY or provide .env.local')
  }
  const sessionPeers = new Map<string, PeerScope>()
  let apiPeer: PeerScope | undefined
  const pendingOAuth = new Map<string, PendingOAuthState>()

  const peerForSession = (key: string): PeerScope => {
    const existing = sessionPeers.get(key)
    if (existing !== undefined && !existing.signal.aborted) return existing
    const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
    sessionPeers.set(key, peer)
    return peer
  }
  const basicPeer = (): PeerScope => {
    if (apiPeer !== undefined && !apiPeer.signal.aborted) return apiPeer
    apiPeer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
    return apiPeer
  }
  const revokeSessionToken = (token: string): void => {
    sessionStore.revoke(token)
    const key = sessionKey(token)
    const peer = sessionPeers.get(key)
    if (peer !== undefined) {
      sessionPeers.delete(key)
      void peer.dispose().catch(() => undefined)
    }
  }
  ctx.effect(() => () => {
    for (const peer of sessionPeers.values()) void peer.dispose().catch(() => undefined)
    sessionPeers.clear()
    if (apiPeer !== undefined) void apiPeer.dispose().catch(() => undefined)
    apiPeer = undefined
  }, 'nomous-auth: Peer lifetimes')

  ctx.connection.authentication.register({
    authenticate(request) {
      const token = readCookie(request.headers instanceof Headers
        ? Object.fromEntries([...request.headers.entries()].map(([key, value]) => [key, value]))
        : request.headers as IncomingMessage['headers'])
      if (token !== undefined) {
        const resolved = sessionStore.resolve(token)
        if (resolved !== undefined) return peerForSession(resolved.key)
      }
      const basic = readBasic(request.headers instanceof Headers
        ? Object.fromEntries([...request.headers.entries()].map(([key, value]) => [key, value]))
        : request.headers as IncomingMessage['headers'])
      if (basic !== undefined && passwordMatches(basic, localCredential)) return basicPeer()
      return undefined
    },
  })

  ctx.inject(['webServer'], (webCtx) => {
    const protocol = webCtx.webServer.protocol
    const originOf = (request: IncomingMessage): string => {
      const host = header(request.headers, 'host')
      return `${protocol}//${host ?? `127.0.0.1:${String(webCtx.webServer.port ?? 80)}`}`
    }
    const sameOrigin = (request: IncomingMessage): boolean => {
      const origin = header(request.headers, 'origin')
      if (origin === undefined) return true
      return origin === originOf(request)
    }
    const authenticatedEmail = (request: IncomingMessage): string | undefined => {
      const token = readCookie(request.headers)
      if (token === undefined) return undefined
      return sessionStore.resolve(token)?.session.email
    }
    const isAuthenticated = (request: IncomingMessage): boolean => {
      if (authenticatedEmail(request) !== undefined) return true
      const basic = readBasic(request.headers)
      return basic !== undefined && passwordMatches(basic, localCredential)
    }
    const issueSession = (
      response: ServerResponse,
      session: { email: string; accessToken: string; refreshToken: string; supabaseExpiresAt?: number | null },
    ): void => {
      const created = sessionStore.create({
        email: session.email,
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        supabaseExpiresAt: session.supabaseExpiresAt ?? null,
      })
      const maxAge = Math.max(1, Math.floor((created.session.localExpiresAt - Date.now()) / 1000))
      response.setHeader('set-cookie', sessionCookie(created.token, maxAge, secureCookies(protocol)))
    }

    const handleAuthRequest = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
      const url = new URL(request.url ?? '/', 'http://nomous.invalid')
      const path = url.pathname.replace(/\/+$/u, '') || '/'
      const method = (request.method ?? 'GET').toUpperCase()

      if (path === '/auth/assets/auth.js') {
        if (method !== 'GET' && method !== 'HEAD') { textError(response, 405, 'method not allowed'); return }
        response.writeHead(200, {
          'content-type': 'text/javascript; charset=utf-8',
          'cache-control': 'no-store',
          'content-length': String(Buffer.byteLength(AUTH_SCRIPT)),
        })
        response.end(method === 'HEAD' ? undefined : AUTH_SCRIPT)
        return
      }

      if (path === '/auth/login') {
        if (method === 'GET' || method === 'HEAD') {
          const errorCode = url.searchParams.get('error')
          const message = errorCode === null ? undefined : ERROR_MESSAGES[errorCode] ?? undefined
          htmlResponse(response, 200, loginPage(message), method)
          return
        }
        if (method !== 'POST') { textError(response, 405, 'method not allowed'); return }
        if (!sameOrigin(request)) { jsonResponse(response, 403, { code: 'cross_origin', message: 'Cross-origin request rejected.' }); return }
        const body = await readBody(request)
        if (body === undefined) { jsonResponse(response, 400, { code: 'invalid_request', message: 'Invalid request body.' }); return }
        const email = stringField(body, 'email')?.trim()
        const password = stringField(body, 'password')
        const html = wantsHtml(request, body)
        if (email === undefined || email.length === 0 || password === undefined || password.length === 0) {
          if (html) redirectResponse(response, '/auth/login?error=invalid_credentials')
          else jsonResponse(response, 400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
          return
        }
        const result = await signInWithPassword(supabase, email, password)
        if (!result.ok) {
          if (html) {
            redirectResponse(response, `/auth/login?error=${result.code}`)
            return
          }
          const status = result.code === 'supabase_unavailable' ? 503 : result.code === 'rate_limit' ? 429 : 401
          const message = result.code === 'invalid_credentials' ? 'Invalid login credentials' : ERROR_MESSAGES[result.code] ?? 'Sign-in failed.'
          jsonResponse(response, status, { code: result.code, message })
          return
        }
        issueSession(response, result.value)
        if (html) {
          redirectResponse(response, '/')
          return
        }
        jsonResponse(response, 200, { ok: true, email: result.value.email })
        return
      }

      if (path === '/auth/oauth/google') {
        if (method !== 'GET' && method !== 'HEAD') { textError(response, 405, 'method not allowed'); return }
        if (supabase === undefined) { redirectResponse(response, '/auth/login?error=supabase_unavailable'); return }
        const verifier = randomBytes(32).toString('base64url')
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        const state = randomBytes(24).toString('base64url')
        const now = Date.now()
        for (const [key, value] of pendingOAuth) if (value.expiresAt <= now) pendingOAuth.delete(key)
        pendingOAuth.set(state, { verifier, expiresAt: now + OAUTH_STATE_TTL_MS })
        const authorize = new URL(`${supabase.url}/auth/v1/authorize`)
        authorize.searchParams.set('provider', 'google')
        authorize.searchParams.set('redirect_to', `${originOf(request)}/auth/callback`)
        authorize.searchParams.set('code_challenge_method', 'S256')
        authorize.searchParams.set('code_challenge', challenge)
        authorize.searchParams.set('state', state)
        redirectResponse(response, authorize.href)
        return
      }

      if (path === '/auth/callback') {
        if (method !== 'GET' && method !== 'HEAD') { textError(response, 405, 'method not allowed'); return }
        const oauthError = url.searchParams.get('error')
        if (oauthError !== null) {
          redirectResponse(response, oauthError === 'access_denied' ? '/auth/login?error=cancelled' : '/auth/login?error=invalid_callback')
          return
        }
        const code = url.searchParams.get('code')
        const state = url.searchParams.get('state')
        const pending = state === null ? undefined : pendingOAuth.get(state)
        if (code === null || state === null || pending === undefined || pending.expiresAt <= Date.now()) {
          redirectResponse(response, '/auth/login?error=invalid_callback')
          return
        }
        pendingOAuth.delete(state)
        const result = await exchangePkceCode(supabase, code, pending.verifier)
        if (!result.ok) {
          redirectResponse(response, `/auth/login?error=${result.code === 'supabase_unavailable' ? 'supabase_unavailable' : 'invalid_callback'}`)
          return
        }
        issueSession(response, result.value)
        redirectResponse(response, '/')
        return
      }

      if (path === '/auth/password-reset') {
        if (method !== 'POST') { textError(response, 405, 'method not allowed'); return }
        if (!sameOrigin(request)) { jsonResponse(response, 403, { code: 'cross_origin', message: 'Cross-origin request rejected.' }); return }
        const body = await readBody(request)
        if (body === undefined) { jsonResponse(response, 400, { code: 'invalid_request', message: 'Invalid request body.' }); return }
        const email = stringField(body, 'email')?.trim()
        const html = wantsHtml(request, body)
        if (email === undefined || email.length === 0) {
          jsonResponse(response, 400, { code: 'invalid_request', message: 'Email is required.' })
          return
        }
        const result = await requestPasswordReset(supabase, email, `${originOf(request)}/auth/reset-password`)
        if (!result.ok) {
          if (html) {
            redirectResponse(response, `/auth/login?error=${result.code}`)
            return
          }
          const status = result.code === 'rate_limit' ? 429 : 503
          jsonResponse(response, status, { code: result.code, message: result.code === 'rate_limit' ? 'Too many attempts. Try again shortly.' : ERROR_MESSAGES[result.code] ?? 'Password reset failed.' })
          return
        }
        if (html) {
          redirectResponse(response, '/auth/login?reset=1')
          return
        }
        jsonResponse(response, 200, { ok: true })
        return
      }

      if (path === '/auth/reset-password') {
        if (method !== 'GET' && method !== 'HEAD') { textError(response, 405, 'method not allowed'); return }
        const errorCode = url.searchParams.get('error')
        const message = errorCode === null ? undefined : ERROR_MESSAGES[errorCode] ?? 'Link jest nieprawidłowy lub wygasł.'
        htmlResponse(response, 200, resetPasswordPage(message), method)
        return
      }

      if (path === '/auth/recovery') {
        if (method !== 'POST') { textError(response, 405, 'method not allowed'); return }
        if (!sameOrigin(request)) { jsonResponse(response, 403, { code: 'cross_origin', message: 'Cross-origin request rejected.' }); return }
        const body = await readBody(request)
        if (body === undefined) { jsonResponse(response, 400, { code: 'invalid_request', message: 'Invalid request body.' }); return }
        const password = stringField(body, 'password')
        const confirmation = stringField(body, 'confirmation')
        const accessToken = stringField(body, 'accessToken')
        const refreshToken = stringField(body, 'refreshToken') ?? ''
        if (password === undefined || password.length < 8) {
          jsonResponse(response, 400, { code: 'invalid_password', message: 'Password must be at least 8 characters.' })
          return
        }
        if (confirmation !== undefined && confirmation !== password) {
          jsonResponse(response, 400, { code: 'invalid_password', message: 'Passwords do not match.' })
          return
        }
        if (accessToken === undefined || accessToken.length === 0) {
          jsonResponse(response, 401, { code: 'invalid_callback', message: 'The reset link is invalid or expired.' })
          return
        }
        const result = await completePasswordRecovery(supabase, accessToken, password)
        if (!result.ok) {
          const status = result.code === 'supabase_unavailable' ? 503 : 401
          jsonResponse(response, status, { code: result.code, message: result.code === 'invalid_callback' ? 'The reset link is invalid or expired.' : ERROR_MESSAGES[result.code] ?? 'Password recovery failed.' })
          return
        }
        issueSession(response, { ...result.value, refreshToken: refreshToken || result.value.refreshToken })
        if (wantsHtml(request, body)) {
          redirectResponse(response, '/')
          return
        }
        jsonResponse(response, 200, { ok: true })
        return
      }

      if (path === '/auth/logout') {
        if (method !== 'POST') { textError(response, 405, 'method not allowed'); return }
        if (!sameOrigin(request)) { jsonResponse(response, 403, { code: 'cross_origin', message: 'Cross-origin request rejected.' }); return }
        const token = readCookie(request.headers)
        if (token !== undefined) revokeSessionToken(token)
        response.setHeader('set-cookie', clearedSessionCookie(secureCookies(protocol)))
        const body = await readBody(request)
        if (body !== undefined && wantsHtml(request, body)) {
          redirectResponse(response, '/auth/login')
          return
        }
        jsonResponse(response, 200, { ok: true })
        return
      }

      if (path === '/auth/session') {
        if (method !== 'GET' && method !== 'HEAD') { textError(response, 405, 'method not allowed'); return }
        const email = authenticatedEmail(request)
        if (email === undefined) {
          jsonResponse(response, 401, { ok: false })
          return
        }
        jsonResponse(response, 200, { ok: true, email })
        return
      }

      textError(response, 404, 'not found')
    }

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: '/auth',
      auth: 'anonymous',
      handler: async (request, response) => {
        await handleAuthRequest(request, response)
      },
    }), 'nomous-auth: public /auth routes')

    // The launcher advertises and opens the plain loopback application URL; no
    // password or launch token ever appears in the URL.
    webCtx.on('webserver/entry-url', (baseUrl, entries) => {
      const url = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
      entries.push({ label: 'Nomous', url, open: true })
    })

    webCtx.on('webserver/request', async (request, response, next) => {
      const url = new URL(request.url ?? '/', 'http://nomous.invalid')
      const path = url.pathname
      if (path === '/auth' || path.startsWith('/auth/')) {
        await next()
        return
      }
      if (isAuthenticated(request)) {
        await next()
        return
      }
      const method = (request.method ?? 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        await next()
        return
      }
      if (path.startsWith('/api/') || path === '/api' || path.startsWith('/plugins/') || path === '/connect') {
        await next()
        return
      }
      const isRoot = path === '/' || path === '/index.html'
      const accept = header(request.headers, 'accept') ?? ''
      const looksLikeAsset = /\.[A-Za-z0-9]+$/u.test(path) && !isRoot
      if (isRoot || (accept.includes('text/html') && !looksLikeAsset)) {
        htmlResponse(response, 200, loginPage(), method)
        return
      }
      await next()
    })
  })
}

/** Expose a deterministic failure message for callers that construct responses directly. */
export function authErrorMessage(code: SupabaseFailureCode): string {
  return ERROR_MESSAGES[code] ?? 'Authentication failed.'
}
