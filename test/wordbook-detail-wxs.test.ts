import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The cover flight lives in the inline `wbd` WXS module. A WXS module that fails to load on the
// device leaves the card standing still with no error in the page, so guard what it needs.
const source = readFileSync('src/components/ctxa/WordbookDetailDialog.vue', 'utf8')
const wxs = source.match(/<script module="wbd" lang="wxs">([\s\S]*?)<\/script>/)![1]

interface Motion { phase: 'open' | 'close', seq: number, geo: Record<string, number | boolean>, src: { x: number, y: number, w: number, h: number } | null }

function loadModule() {
  const mod = { exports: {} as { move: (motion: Motion, previous: unknown, owner: unknown) => void } }
  // eslint-disable-next-line no-new-func -- runs the WXS source as plain ES5 for the test
  new Function('module', wxs)(mod)
  return mod.exports
}

function createOwner() {
  const styles: Record<string, Record<string, unknown>> = {}
  const state = {}
  return {
    styles,
    owner: {
      selectComponent: (selector: string) => ({ setStyle: (style: Record<string, unknown>) => styles[selector] = style }),
      getState: () => state,
      requestAnimationFrame: (callback: () => void) => callback(),
    },
  }
}

const geo = { left: 16, width: 343, heroHeight: 328, overlap: 28, barHeight: 104, thumbLeft: 20, thumbTop: 12, thumbWidth: 64, thumbHeight: 80, reduce: false }
const src = { x: 32, y: 300, w: 64, h: 80 }

describe('wordbook detail WXS module', () => {
  it('keeps its source ASCII only, since the device can refuse other characters there', () => {
    expect([...wxs].filter(char => char > '~')).toEqual([])
  })

  it('flies the cover from the Profile cover into the upper card', () => {
    const { owner, styles } = createOwner()
    loadModule().move({ phase: 'open', seq: 1, geo, src }, null, owner)
    expect(styles['.ctxa-wbd__hero']).toMatchObject({ transform: 'translate3d(0px, 0px, 0) scale(1)', opacity: 1 })
    expect(String(styles['.ctxa-wbd__hero'].transition)).toContain('transform 600ms')
  })

  it('lands on the Profile cover with its corners and no shadow, then fades off it', () => {
    const { owner, styles } = createOwner()
    loadModule().move({ phase: 'close', seq: 2, geo, src }, null, owner)
    const hero = styles['.ctxa-wbd__hero']
    const scale = src.w / geo.width
    expect(hero.transform).toBe(`translate3d(16px, 300px, 0) scale(${scale})`)
    expect(hero['border-radius']).toBe(`${2 / scale}px ${6 / scale}px ${6 / scale}px ${2 / scale}px`)
    expect(hero['box-shadow']).toBe('0 18px 44px rgba(8, 10, 8, 0)')
    expect(hero.opacity).toBe(0)
    expect(String(hero.transition)).toContain('opacity 140ms linear 360ms')
  })
})
