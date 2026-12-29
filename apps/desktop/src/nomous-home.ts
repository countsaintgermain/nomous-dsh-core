/** Nomous desktop data-root resolution independent of DSH's shared default. */

import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** Directory name under the user's home used when no operator override is set. */
export const NOMOUS_DSH_HOME_DIR_NAME = '.dsh-nomous'

/** Electron user-data directory name under the resolved Nomous DSH home. */
export const NOMOUS_USER_DATA_DIR_NAME = 'desktop-user-data'

/** Electron application operations needed to install the Nomous data roots. */
export interface NomousDesktopHomeApplication {
  readonly commandLine: {
    hasSwitch(name: string): boolean
  }
  setPath(name: 'userData', path: string): void
}

/** The Nomous data roots resolved by the desktop bootstrap. */
export interface NomousDesktopHome {
  readonly dshHome: string
  readonly userData: string
}

/**
 * Resolve the Nomous desktop DSH home without falling back to DSH's shared `~/.dsh`.
 * @param env - environment that may carry the operator's explicit `DSH_HOME`.
 * @param homeDirectory - user home used for the default root.
 * @returns the absolute Nomous DSH home.
 */
export function resolveNomousDshHome(
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory: string = homedir(),
): string {
  const override = env.DSH_HOME
  if (override !== undefined && override.trim().length > 0) return resolveDshHome(undefined, env)
  return resolve(homeDirectory, NOMOUS_DSH_HOME_DIR_NAME)
}

/**
 * Resolve Electron's user-data root for a Nomous DSH home.
 * @param dshHome - already resolved Nomous DSH home.
 * @returns the Nomous-owned Electron user-data directory.
 */
export function resolveNomousUserData(dshHome: string): string {
  return join(dshHome, NOMOUS_USER_DATA_DIR_NAME)
}

/**
 * Install the dedicated Nomous DSH home and Electron user-data root for this process.
 * @param app - Electron application facade that owns the user-data path.
 * @param env - environment to resolve from and update with the installed absolute DSH_HOME.
 * @param homeDirectory - user home used when no explicit DSH_HOME exists.
 * @returns the resolved DSH home and Electron user-data directory.
 */
export function installNomousDesktopHome(
  app: NomousDesktopHomeApplication,
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory: string = homedir(),
): NomousDesktopHome {
  const dshHome = resolveNomousDshHome(env, homeDirectory)
  const userData = resolveNomousUserData(dshHome)
  env.DSH_HOME = dshHome
  if (!app.commandLine.hasSwitch('user-data-dir')) {
    mkdirSync(userData, { recursive: true, mode: 0o700 })
    app.setPath('userData', userData)
  }
  return { dshHome, userData }
}
