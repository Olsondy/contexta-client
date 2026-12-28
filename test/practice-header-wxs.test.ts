import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { wordDisplaySize } from '../src/domain/word-display'

// The practice header collapse lives in the inline `practiceHeader` WXS module (Client ADR 0044 §1).
const source = readFileSync('src/components/ctxa/PracticeHeader.vue', 'utf8')
const wxs = source.match(/<script module="practiceHeader" lang="wxs">([\s\S]*?)<\/script>/)![1]

type Handler = (event: unknown, owner: unknown) => void
interface Module { configure: (geo: unknown, previous: unknown, owner: unknown) => void, scroll: Handler, touchstart: Handler, touchend: Handler }

function loadModule(): Module {
  const mod = { exports: {} as Module }
  // eslint-disable-next-line no-new-func -- runs the WXS source as plain ES5 for the test
  new Function('module', wxs)(mod)
  return mod.exports
}

function createOwner() {
  const styles: Record<string, Record<string, unknown>> = {}
  const classes = new Set<string>()
  const state = {}
  const callMethod = vi.fn()
  return {
    styles,
    classes,
    callMethod,
    owner: {
      selectComponent: (selector: string) => ({
        setStyle: (style: Record<string, unknown>) => styles[selector] = style,
        addClass: (name: string) => classes.add(name),
        removeClass: (name: string) => classes.delete(name),
      }),
      getState: () => state,
      callMethod,
    },
  }
}

const geo = { top: 50, width: 390, viewport: 800, capsuleLeft: 296, base: 28, natural: 120, reducedMotion: false, seq: 0, hold: -1 }
const WORD = '.ctxa-practice-header__word'
const ACTIONS = '.ctxa-practice-header__actions'
const SURFACE = '.ctxa-practice-header__surface'

function setup(overrides: Partial<typeof geo> = {}) {
  const header = loadModule()
  const fake = createOwner()
  header.configure({ ...geo, ...overrides }, null, fake.owner)
  // 1800px of content in an 800px viewport: the content ends at scrollTop 1000.
  const scroll = (scrollTop: number) => header.scroll({ detail: { scrollTop, scrollHeight: 1800 } }, fake.owner)
  return { header, scroll, ...fake }
}

describe('practice header WXS module', () => {
  it('keeps its source ASCII only, since the device can refuse other characters there', () => {
    expect([...wxs].filter(char => char > '~')).toEqual([])
  })

  it('opens with the word on its own row and the actions shown', () => {
    const { styles } = setup()
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
    expect(styles[ACTIONS]).toMatchObject({ 'opacity': 1, 'pointer-events': 'auto' })
    expect(styles[SURFACE].transform).toBe('translate3d(0, 0px, 0)')
  })

  it('follows the scroll: the actions fade first, the word rises beside back at 21px', () => {
    const { scroll, styles, classes } = setup()
    scroll(36)
    expect(styles[ACTIONS]['pointer-events']).toBe('auto')
    expect(Number(styles[ACTIONS].opacity)).toBeLessThan(0.1)
    scroll(72)
    expect(styles[WORD].transform).toBe(`translate3d(38px, -46px, 0) scale(${21 / 28})`)
    expect(styles[ACTIONS]).toMatchObject({ 'opacity': 0, 'pointer-events': 'none' })
    expect(styles[SURFACE].transform).toBe('translate3d(0, -72px, 0)')
    expect(styles[SURFACE]).not.toHaveProperty('height')
    expect(classes.has('ctxa-practice-header__surface--scrolled')).toBe(true)
  })

  it('shrinks a long word further so it still fits beside the capsule when collapsed', () => {
    const { scroll, styles } = setup({ base: 22, natural: 300 })
    scroll(72)
    expect(styles[WORD].transform).toBe(`translate3d(38px, -46px, 0) scale(${(296 - 12 - 58) / 300})`)
  })

  it('asks to settle only after the finger lifts inside the collapse range', () => {
    const { header, owner, scroll, callMethod } = setup()
    header.touchstart({}, owner)
    scroll(30)
    expect(callMethod).not.toHaveBeenCalled()
    header.touchend({}, owner)
    expect(callMethod).toHaveBeenCalledWith('onHeaderSettle', { y: 30 })
    callMethod.mockClear()
    scroll(31)
    expect(callMethod).toHaveBeenCalledWith('onHeaderSettle', { y: 31 })
  })

  it('drops a pending settle once a fling carries the content past the range', () => {
    const { header, owner, scroll, callMethod } = setup()
    header.touchstart({}, owner)
    scroll(20)
    header.touchend({}, owner)
    scroll(50)
    callMethod.mockClear()
    scroll(400)
    scroll(900)
    expect(callMethod.mock.calls).toEqual([['onHeaderSettle', { y: -1 }]])
  })

  it('drops a pending settle when a finger comes back', () => {
    const { header, owner, scroll, callMethod } = setup()
    scroll(30)
    callMethod.mockClear()
    header.touchstart({}, owner)
    expect(callMethod).toHaveBeenCalledWith('onHeaderSettle', { y: -1 })
  })

  it('eases a step that skips most of the range and follows small steps directly', () => {
    const { scroll, styles } = setup()
    scroll(10)
    expect(styles[WORD].transition).toBe('none')
    scroll(300)
    expect(String(styles[WORD].transition)).toContain('140ms')
    expect(styles[WORD].transform).toContain('scale(0.75)')
  })

  it('stays collapsed while iOS springs back from past the end of the content', () => {
    const { scroll, styles } = setup()
    scroll(600)
    scroll(990)
    scroll(1060)
    scroll(1030)
    scroll(1000)
    expect(styles[WORD].transform).toContain('scale(0.75)')
    scroll(980)
    scroll(960)
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
  })

  it('reopens in place on a swipe back past the range and collapses again going on', () => {
    const { scroll, styles } = setup()
    scroll(400)
    scroll(380)
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
    expect(String(styles[WORD].transition)).toContain('260ms')
    scroll(360)
    scroll(380)
    expect(styles[WORD].transform).toContain('scale(0.75)')
  })

  it('stays open while the reopened content returns to the top', () => {
    const { scroll, styles } = setup()
    scroll(400)
    scroll(300)
    scroll(60)
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
  })

  it('switches without interpolation when motion is reduced', () => {
    const { scroll, styles } = setup({ reducedMotion: true })
    scroll(30)
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
    scroll(50)
    expect(styles[WORD].transform).toContain('scale(0.75)')
    expect(styles[WORD].transition).toBe('none')
  })

  it('keeps the content where an in-place reveal put it and finishes the header at the nearer end', () => {
    const { header, owner, scroll, styles, callMethod } = setup({ hold: 30 })
    scroll(30)
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
    header.touchstart({}, owner)
    header.touchend({}, owner)
    expect(callMethod).not.toHaveBeenCalled()
    const collapsed = setup({ hold: 50 })
    collapsed.scroll(50)
    expect(collapsed.styles[WORD].transform).toContain('scale(0.75)')
    expect(collapsed.callMethod).not.toHaveBeenCalled()
  })

  it('starts open again when the content is reset', () => {
    const { header, owner, scroll, styles } = setup()
    scroll(72)
    header.configure({ ...geo, seq: 1 }, geo, owner)
    expect(styles[WORD].transform).toBe('translate3d(0px, 0px, 0) scale(1)')
  })
})

describe('word display size', () => {
  it('matches the card back: 28px, then 25px from 13 letters and 22px from 16', () => {
    expect([wordDisplaySize('a'.repeat(12)), wordDisplaySize('a'.repeat(13)), wordDisplaySize('a'.repeat(16))]).toEqual([28, 25, 22])
  })
})
