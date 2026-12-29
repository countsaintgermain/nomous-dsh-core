/** Nomous removes the DeepSeek account settings surface from the shipped web composition. */
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

it('disables the DeepSeek account settings surface in the shipped web composition', () => {
  const rows = loadOverlayPatches(
    'nomous-account-pruning',
    fileURLToPath(new URL('../../../bundle/web-app/cordis.patch.yml', import.meta.url)),
  ).flatMap(patch => patch.insert ?? [])
  const row = rows.find(entry => entry.id === 'ui-settings-account')
  expect(row).toBeDefined()
  expect(row?.disabled).toBe(true)
})
