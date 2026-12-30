import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  NOMOUS_DSH_HOME_DIR_NAME,
  NOMOUS_USER_DATA_DIR_NAME,
  installNomousDesktopHome,
  resolveNomousDshHome,
  resolveNomousUserData,
} from '../src/nomous-home.ts'
import { resolveDesktopPaths } from '../src/paths.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-nomous-home-'))
  roots.push(root)
  return root
}

function fakeApp(explicitUserData: boolean): {
  app: {
    getPath: ReturnType<typeof vi.fn<(name: 'userData') => string>>
    setPath: ReturnType<typeof vi.fn<(name: 'userData', path: string) => void>>
    commandLine: { hasSwitch: ReturnType<typeof vi.fn<(name: string) => boolean>> }
  }
} {
  return {
    app: {
      getPath: vi.fn<(name: 'userData') => string>(() => '/old-user-data'),
      setPath: vi.fn<(name: 'userData', path: string) => void>(),
      commandLine: { hasSwitch: vi.fn((name: string) => explicitUserData && name === 'user-data-dir') },
    },
  }
}

describe('resolveNomousDshHome', () => {
  it('defaults to the dedicated Nomous home when DSH_HOME is unset', () => {
    expect(resolveNomousDshHome({}, '/Users/example')).toBe(join('/Users/example', NOMOUS_DSH_HOME_DIR_NAME))
  })

  it.each(['', '   ', '\t\n'])('treats DSH_HOME %j as unset', (value) => {
    expect(resolveNomousDshHome({ DSH_HOME: value }, '/Users/example')).toBe(
      join('/Users/example', NOMOUS_DSH_HOME_DIR_NAME),
    )
  })

  it('uses a non-blank absolute DSH_HOME unchanged', () => {
    expect(resolveNomousDshHome({ DSH_HOME: '/tmp/nomous-home' }, '/Users/example')).toBe('/tmp/nomous-home')
  })

  it('expands a tilde in an explicit DSH_HOME', () => {
    expect(resolveNomousDshHome({ DSH_HOME: '~/custom-home' }, '/Users/example')).toBe(
      join(homedir(), 'custom-home'),
    )
  })

  it('normalizes a relative DSH_HOME like DSH does', () => {
    expect(resolveNomousDshHome({ DSH_HOME: 'relative-home' }, '/Users/example')).toBe(resolve('relative-home'))
  })
})

describe('resolveNomousUserData', () => {
  it('derives Electron user data from the Nomous DSH home', () => {
    expect(resolveNomousUserData('/tmp/nomous-home')).toBe(
      join('/tmp/nomous-home', NOMOUS_USER_DATA_DIR_NAME),
    )
  })
})

describe('resolveDesktopPaths', () => {
  it('defaults the desktop profile to the dedicated Nomous home', () => {
    vi.stubEnv('DSH_HOME', '')

    expect(resolveDesktopPaths().profile).toBe(
      join(resolveNomousDshHome(), 'profiles', 'desktop'),
    )
  })

  it('still honours an explicit DSH_HOME', () => {
    vi.stubEnv('DSH_HOME', '/tmp/custom-desktop-home')

    expect(resolveDesktopPaths().profile).toBe('/tmp/custom-desktop-home/profiles/desktop')
  })
})

describe('installNomousDesktopHome', () => {
  it('sets DSH_HOME and the Electron userData root to the dedicated Nomous home', () => {
    const root = tempRoot()
    const { app } = fakeApp(false)
    const env: NodeJS.ProcessEnv = {}

    const selected = installNomousDesktopHome(app, env, root)
    const dshHome = join(root, '.dsh-nomous')
    const userData = join(dshHome, 'desktop-user-data')

    expect(selected).toEqual({ dshHome, userData })
    expect(env.DSH_HOME).toBe(dshHome)
    expect(app.setPath).toHaveBeenCalledExactlyOnceWith('userData', userData)
    expect(statSync(userData).isDirectory()).toBe(true)
    expect(statSync(userData).mode & 0o777).toBe(0o700)
  })

  it('honours an explicit DSH_HOME without creating the default Nomous home', () => {
    const root = tempRoot()
    const { app } = fakeApp(false)
    const env: NodeJS.ProcessEnv = { DSH_HOME: join(root, 'operator-home') }

    const selected = installNomousDesktopHome(app, env, root)
    const userData = join(root, 'operator-home', 'desktop-user-data')

    expect(selected).toEqual({ dshHome: env.DSH_HOME, userData })
    expect(env.DSH_HOME).toBe(join(root, 'operator-home'))
    expect(app.setPath).toHaveBeenCalledExactlyOnceWith('userData', userData)
    expect(existsSync(join(root, '.dsh-nomous'))).toBe(false)
  })

  it('leaves explicit development --user-data-dir selection alone', () => {
    const root = tempRoot()
    const { app } = fakeApp(true)
    const env: NodeJS.ProcessEnv = {}

    const selected = installNomousDesktopHome(app, env, root)
    const dshHome = join(root, '.dsh-nomous')

    expect(selected).toEqual({ dshHome, userData: join(dshHome, 'desktop-user-data') })
    expect(env.DSH_HOME).toBe(dshHome)
    expect(app.setPath).not.toHaveBeenCalled()
    expect(existsSync(join(dshHome, 'desktop-user-data'))).toBe(false)
  })

  it('does not read or modify the shared DSH home', () => {
    const root = tempRoot()
    const oldHome = join(root, '.dsh')
    mkdirSync(join(oldHome, 'profiles', 'desktop'), { recursive: true })
    writeFileSync(join(oldHome, 'profiles', 'desktop', 'session.json'), '{"session":"dsh"}\n')
    writeFileSync(join(oldHome, 'credentials.json'), '{"token":"dsh"}\n')
    const before = readFileSync(join(oldHome, 'profiles', 'desktop', 'session.json'), 'utf8')
    const beforeCredentials = readFileSync(join(oldHome, 'credentials.json'), 'utf8')
    const { app } = fakeApp(false)

    installNomousDesktopHome(app, {}, root)

    expect(readFileSync(join(oldHome, 'profiles', 'desktop', 'session.json'), 'utf8')).toBe(before)
    expect(readFileSync(join(oldHome, 'credentials.json'), 'utf8')).toBe(beforeCredentials)
    expect(readdirSync(join(root, '.dsh-nomous'))).toEqual([NOMOUS_USER_DATA_DIR_NAME])
    expect(readdirSync(join(root, '.dsh-nomous', NOMOUS_USER_DATA_DIR_NAME))).toEqual([])
  })
})
