/** Nomous brand slots, About page, and account action for the DSH shell. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { NomousBrandMark, NomousBrandName } from './Brand.tsx'
import { NomousHomeFrame } from './NomousHomeFrame.tsx'
import { NomousAbout } from './NomousAbout.tsx'
import { NomousAccountAction } from './NomousAccountAction.tsx'

/** Required services: the UI slot registry and the theme owner the home frame receives. */
export const inject = ['slots', 'theme']

/**
 * Register Nomous branding and shell surfaces through DSH public slots.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
    name: 'conversation.hero.frame',
    id: 'nomous-home',
  }, NomousHomeFrame))
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark' }, NomousBrandMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name' }, NomousBrandName)
    }))
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'nomous-account',
    order: 0,
  }, NomousAccountAction))
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'nomous-about',
    order: 90,
    label: 'O programie',
  }, NomousAbout))
}
