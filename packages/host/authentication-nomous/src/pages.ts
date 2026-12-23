/** Server-rendered Nomous sign-in, recovery, and auth client script. */

/** Script served at `/auth/assets/auth.js`; holds recovery tokens only in closure memory. */
export const AUTH_SCRIPT = `(() => {
  'use strict'
  const errorText = (code, fallback) => {
    switch (code) {
      case 'invalid_credentials': return 'Nieprawidłowy e-mail lub hasło.'
      case 'cancelled': return 'Logowanie przez Google zostało anulowane.'
      case 'invalid_callback': return 'Link logowania jest nieprawidłowy lub wygasł.'
      case 'rate_limit': return 'Zbyt wiele prób. Spróbuj ponownie wkrótce.'
      case 'supabase_unavailable': return 'Usługa logowania jest chwilowo niedostępna.'
      case 'invalid_password': return 'Hasło musi mieć co najmniej 8 znaków. Hasła muszą być takie same.'
      default: return fallback || 'Wystąpił błąd logowania.'
    }
  }
  const showError = (element, text) => {
    if (!element) return
    element.textContent = text
    element.hidden = false
  }
  const post = (url, body) => fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const query = new URLSearchParams(location.search)
  const errorBox = document.getElementById('auth-error')
  if (query.get('error')) showError(errorBox, errorText(query.get('error'), ''))
  if (query.get('reset') === '1') {
    const resetForm = document.getElementById('reset-form')
    if (resetForm) {
      resetForm.hidden = false
      resetForm.scrollIntoView({ block: 'nearest' })
    }
  }
  const loginForm = document.getElementById('login-form')
  if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const data = new FormData(loginForm)
      const response = await post('/auth/login', {
        email: String(data.get('email') || ''),
        password: String(data.get('password') || ''),
      }).catch(() => undefined)
      if (!response) { showError(errorBox, errorText('supabase_unavailable', '')); return }
      const body = await response.json().catch(() => ({}))
      if (!response.ok) { showError(errorBox, errorText(body.code, body.message)); return }
      location.assign('/')
    })
  }
  const resetForm = document.getElementById('reset-form')
  if (resetForm) {
    resetForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const data = new FormData(resetForm)
      const message = document.getElementById('reset-message')
      const response = await post('/auth/password-reset', { email: String(data.get('email') || '') })
        .catch(() => undefined)
      if (!response || !response.ok) {
        const body = response ? await response.json().catch(() => ({})) : {}
        showError(errorBox, errorText(body.code, 'Nie udało się wysłać linku.'))
        if (message) message.hidden = true
        return
      }
      showError(errorBox, '')
      if (errorBox) errorBox.hidden = true
      if (message) {
        message.textContent = 'Jeśli konto istnieje, wysłaliśmy link do zmiany hasła.'
        message.hidden = false
      }
    })
  }
  const recoveryForm = document.getElementById('recovery-form')
  if (recoveryForm) {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
    const accessToken = hash.get('access_token') || ''
    const refreshToken = hash.get('refresh_token') || ''
    if (hash.toString().length > 0 && history.replaceState) {
      history.replaceState(null, '', location.pathname + location.search)
    }
    recoveryForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const data = new FormData(recoveryForm)
      const password = String(data.get('password') || '')
      const confirmation = String(data.get('confirmation') || '')
      if (password.length < 8) { showError(errorBox, 'Hasło musi mieć co najmniej 8 znaków.'); return }
      if (password !== confirmation) { showError(errorBox, 'Hasła muszą być takie same.'); return }
      const response = await post('/auth/recovery', { password, accessToken, refreshToken }).catch(() => undefined)
      if (!response) { showError(errorBox, errorText('supabase_unavailable', '')); return }
      const body = await response.json().catch(() => ({}))
      if (!response.ok) { showError(errorBox, errorText(body.code, body.message)); return }
      location.assign('/')
    })
  }
})()
`

const SHARED_STYLE = `
  :root { color-scheme: dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #151517; color: #f5f5f7; }
  main { width: min(420px, calc(100vw - 32px)); background: #1e1e22; border: 1px solid #303038; border-radius: 14px; padding: 28px; }
  h1 { margin: 0 0 8px; font-size: 26px; }
  p { color: #b7b7c2; line-height: 1.45; }
  label { display: block; margin: 14px 0 0; font-size: 14px; color: #d9d9e3; }
  input { box-sizing: border-box; width: 100%; margin-top: 6px; padding: 10px 12px; border-radius: 8px; border: 1px solid #3a3a44; background: #151517; color: #f5f5f7; font: inherit; }
  button, a.button { display: block; box-sizing: border-box; width: 100%; margin-top: 18px; padding: 11px 14px; border: 0; border-radius: 8px; background: #6d5efc; color: #fff; font: inherit; font-weight: 600; text-align: center; text-decoration: none; cursor: pointer; }
  a.button.secondary { background: #2a2a33; }
  .error { margin-top: 14px; padding: 10px 12px; border-radius: 8px; background: #3b1d22; color: #ffb4be; }
  .message { margin-top: 14px; padding: 10px 12px; border-radius: 8px; background: #1d2f26; color: #b9f1cd; }
  .muted { font-size: 13px; color: #8f8f9d; }
  .divider { margin: 18px 0; border-top: 1px solid #303038; }
`

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

/** Render the Polish sign-in page; no shell assets or tokens appear in the document. */
export function loginPage(errorMessage?: string): string {
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nomous — Zaloguj się</title>
<style>${SHARED_STYLE}</style>
</head>
<body data-nomous-auth="login">
<main>
  <h1>Nomous</h1>
  <p>Zaloguj się, aby przejść do swojej przestrzeni pracy.</p>
  <p id="auth-error" class="error" role="alert"${errorMessage === undefined ? ' hidden' : ''}>${errorMessage === undefined ? '' : escapeHtml(errorMessage)}</p>
  <form id="login-form" method="post" action="/auth/login">
    <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
    <label>Hasło<input name="password" type="password" autocomplete="current-password" required></label>
    <button type="submit">Zaloguj się</button>
  </form>
  <div class="divider"></div>
  <a class="button secondary" href="/auth/oauth/google">Zaloguj się przez Google</a>
  <div class="divider"></div>
  <form id="reset-form" method="post" action="/auth/password-reset" hidden>
    <label>E-mail do zmiany hasła<input name="email" type="email" autocomplete="email" required></label>
    <button type="submit" class="secondary">Wyślij link do zmiany hasła</button>
    <p id="reset-message" class="message" role="status" hidden></p>
  </form>
  <p class="muted">Nie pamiętasz hasła? <a href="/auth/login?reset=1">Zmień hasło</a>.</p>
</main>
<script src="/auth/assets/auth.js" defer></script>
</body>
</html>
`
}

/** Render the password recovery page. Tokens are read from the URL fragment and stripped by script. */
export function resetPasswordPage(errorMessage?: string): string {
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nomous — Zmiana hasła</title>
<style>${SHARED_STYLE}</style>
</head>
<body data-nomous-auth="reset">
<main>
  <h1>Ustaw nowe hasło</h1>
  <p>Wpisz nowe hasło do swojego konta Nomous.</p>
  <p id="auth-error" class="error" role="alert"${errorMessage === undefined ? ' hidden' : ''}>${errorMessage === undefined ? '' : escapeHtml(errorMessage)}</p>
  <div id="recovery-invalid" hidden>
    <p class="error">Link jest nieprawidłowy lub wygasł.</p>
    <a class="button secondary" href="/auth/login?reset=1">Poproś o nowy link</a>
  </div>
  <form id="recovery-form" method="post" action="/auth/recovery">
    <label>Nowe hasło<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
    <label>Powtórz hasło<input name="confirmation" type="password" autocomplete="new-password" minlength="8" required></label>
    <button type="submit">Zapisz nowe hasło</button>
  </form>
  <p class="muted"><a href="/auth/login?reset=1">Poproś o nowy link</a></p>
</main>
<script src="/auth/assets/auth.js" defer></script>
</body>
</html>
`
}
