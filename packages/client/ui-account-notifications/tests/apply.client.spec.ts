/** Nomous removes DeepSeek account notifications from the shipped web composition. */
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

it('disables DeepSeek account notifications in the shipped web composition', () => {
  const rows = loadOverlayPatches(
    'nomous-account-notifications-pruning',
    fileURLToPath(new URL('../../../bundle/web-app/cordis.patch.yml', import.meta.url)),
  ).flatMap(patch => patch.insert ?? [])
  const row = rows.find(entry => entry.id === 'ui-account-notifications')
  expect(row).toBeDefined()
  expect(row?.disabled).toBe(true)
})
