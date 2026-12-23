import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (relative: string) => readFile(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

describe('Nomous desktop authentication gate (P0 bypass regression)', () => {
  it('does not mount the private desktop credential provider', async () => {
    const hostSource = await read('../../desktop-host/src/index.ts')
    expect(hostSource).not.toContain('dsh-host-authentication-desktop')
    expect(hostSource).not.toMatch(/plugin\([^)]*DesktopAuthentication/u)
    expect(hostSource).not.toContain('from \'@deepseek-ai/dsh-host-authentication-desktop\'')
    expect(hostSource).not.toContain('dsh-desktop-session')
  })

  it('uses the Nomous Supabase auth plugin instead of DSH launch-token auth', async () => {
    const patch = await read('../../../packages/bundle/web-app/cordis.patch.yml')
    expect(patch).toContain('@deepseek-ai/dsh-host-authentication-nomous')
    expect(patch).not.toMatch(/^\s*- id: authentication-token\s*$/mu)
  })

  it('gates the desktop shell on the Host session and forwards only the Nomous session cookie', async () => {
    const main = await read('../src/main.ts')
    expect(main).toContain('hostSessionAuthenticated(targetHost, hostSession)')
    expect(main).toContain('forwardWebRequest(request, targetHost, hostSession)')
    expect(main).not.toContain('hostCookie')
    expect(main).not.toContain('ready.authenticationCookie')
    const webDocument = await read('../src/web-document.ts')
    expect(webDocument).toContain('nomous_session')
  })
})
