import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** Render the Nomous brand mark. */
export function NomousBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Nomous" data-nomous-brand-mark="">
      <rect width="32" height="32" rx="8" fill="#6d5efc" />
      <path d="M9 23V9h3.2l7.6 9.1V9H23v14h-3.1l-7.7-9.2V23H9Z" fill="#fff" />
    </svg>
  )
}

/** Render the Nomous product name. */
export function NomousBrandName() {
  return <span data-nomous-brand-name="" style={{ fontWeight: 700, letterSpacing: '-0.02em' }}>Nomous</span>
}

/** Kept aliases for the original brand slot exports. */
export const OfficialBrandMark = NomousBrandMark
export const OfficialBrandName = NomousBrandName
