/** Nomous keeps DeepSeek product telemetry and analytics out of the shipped web composition. */
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

it('disables DeepSeek product telemetry and analytics in the shipped web composition', () => {
  const rows = loadOverlayPatches(
    'nomous-product-analytics-pruning',
    fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)),
  ).flatMap(patch => patch.insert ?? [])
  for (const id of ['desktop-product-telemetry', 'product-analytics']) {
    const row = rows.find(entry => entry.id === id)
    expect(row, id).toBeDefined()
    expect(row?.disabled, id).toBe(true)
  }
})
