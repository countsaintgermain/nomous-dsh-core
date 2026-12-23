import type { ReactNode } from 'react'

/** Blank-home layer kept deliberately empty; Nomous uses the base DSH layout without the official whale. */
export function NomousHomeFrame({ children }: { children?: ReactNode }) {
  return <>{children}</>
}
