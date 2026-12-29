/** Filesystem ownership for the Electron-managed desktop installation. */

import { join } from 'node:path'
import { resolveNomousDshHome } from './nomous-home.ts'

/** Stable desktop installation paths under the dedicated Nomous DSH home. */
export interface DesktopPaths {
  readonly profile: string
  readonly lock: string
}

/**
 * Resolve every Nomous-owned desktop path under its dedicated DSH home.
 * @param dshHome - Nomous DSH home; defaults to the Nomous-owned resolver.
 * @returns immutable desktop path set.
 */
export function resolveDesktopPaths(dshHome: string = resolveNomousDshHome()): DesktopPaths {
  return {
    profile: join(dshHome, 'profiles', 'desktop'),
    lock: join(dshHome, 'profiles', 'desktop', 'lock'),
  }
}
