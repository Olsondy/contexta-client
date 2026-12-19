import { createGenerator } from 'unocss'
import { describe, expect, it } from 'vitest'
import { assertPageMotionVisibility, pageMotionOpacity } from '../scripts/check-page-motion-css.mjs'
import unoConfig from '../uno.config.ts'

describe('primary page visibility after depth entry', () => {
  it.each([false, true])('keeps content visible with image opacity utilities present: %s', async (withImages) => {
    const generator = await createGenerator(unoConfig)
    const { css } = await generator.generate([
      'ctxa-page-motion',
      'ctxa-motion-idle',
      'ctxa-motion-enter',
      'ctxa-motion-repeat',
      ...(withImages ? ['opacity-0', 'opacity-100'] : []),
    ].join(' '), { preflights: false })
    expect(() => assertPageMotionVisibility(css)).not.toThrow()
  })

  it('catches the merged-selector regression even though the idle class exists', () => {
    const css = '.ctxa-motion-idle,.opacity-100{opacity:1}.ctxa-page-motion{opacity:0}'
    expect(pageMotionOpacity(css, ['ctxa-page-motion', 'ctxa-motion-idle'])).toBe(0)
    expect(() => assertPageMotionVisibility(css)).toThrow('transparent after entry')
  })

  it('ignores keyframes and reduced-motion overrides when checking the ordinary idle state', () => {
    const css = '@keyframes entry{from{opacity:0}to{opacity:1}}'
      + '@media(prefers-reduced-motion:reduce){.ctxa-page-motion{opacity:1!important}}'
      + '.ctxa-page-motion.ctxa-motion-idle{opacity:1}.ctxa-page-motion{opacity:0}'
    expect(() => assertPageMotionVisibility(css)).not.toThrow()
  })
})
