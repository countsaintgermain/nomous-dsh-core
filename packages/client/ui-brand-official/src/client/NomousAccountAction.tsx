import { useEffect, useState } from 'react'

interface SessionResponse {
  ok?: boolean
  email?: string
}

/** Signed-in Nomous account action in the sidebar footer. */
export function NomousAccountAction() {
  const [email, setEmail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void fetch('/auth/session', { credentials: 'same-origin' })
      .then(async response => response.ok ? await response.json() as SessionResponse : undefined)
      .then((body) => { if (active && typeof body?.email === 'string') setEmail(body.email) })
      .catch(() => undefined)
    return () => { active = false }
  }, [])

  const signOut = async (): Promise<void> => {
    setBusy(true)
    try {
      await fetch('/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', origin: location.origin },
        body: '{}',
      })
    } finally {
      location.assign('/')
    }
  }

  return (
    <button
      type="button"
      data-nomous-account-action=""
      aria-label={email === null ? 'Konto Nomous' : `Konto Nomous: ${email}`}
      disabled={busy}
      onClick={() => { void signOut() }}
      style={{
        display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 10px',
        border: '1px solid var(--dsw-alias-border-l1, #333)', borderRadius: '8px',
        background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit',
      }}
    >
      <span aria-hidden="true" style={{ fontWeight: 700 }}>N</span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {email === null ? 'Konto Nomous' : email}
      </span>
    </button>
  )
}
