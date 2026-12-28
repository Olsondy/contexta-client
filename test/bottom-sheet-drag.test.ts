import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

interface DragSettings {
  session: number
  disabled: boolean
  reducedMotion: boolean
}

interface Touch {
  identifier: number
  pageX: number
  pageY: number
}

interface TouchEvent {
  timeStamp: number
  touches: Touch[]
  changedTouches: Touch[]
  currentTarget?: { dataset: { dragSettings: DragSettings } }
}

interface Descriptor {
  setStyle: (style: Record<string, string | number>) => void
  getComputedStyle: (names: string[]) => { height: string, transform: string }
}

interface Owner {
  getState: () => Record<string, unknown>
  selectComponent: (selector: string) => Descriptor
  callMethod: (name: string, payload: { session: number, duration: number }) => void
}

interface DragModule {
  configure: (settings: DragSettings, previous: DragSettings | null, owner: Owner) => void
  touchstart: (event: TouchEvent, owner: Owner) => boolean
  touchmove: (event: TouchEvent, owner: Owner) => boolean
  touchend: (event: TouchEvent, owner: Owner) => boolean
  touchcancel: (event: TouchEvent, owner: Owner) => boolean
}

// Execute the real ES5 WXS module, with only the native descriptor contract.
const wxsModule = { exports: {} as DragModule }
const source = readFileSync('src/components/ctxa/BottomSheet.vue', 'utf8')
const gesture = source.match(/<script module="sheetDrag" lang="wxs">([\s\S]*?)<\/script>/)?.[1]
if (!gesture)
  throw new Error('BottomSheet is missing its WXS gesture module')
runInNewContext(`Number.parseFloat = undefined; Number.parseInt = undefined;\n${gesture}`, {
  module: wxsModule,
  window: undefined,
  document: undefined,
}, { timeout: 1000 })
const drag = wxsModule.exports

function create(settings: Partial<DragSettings> = {}) {
  const state: Record<string, unknown> = {}
  const sheetStyles: Record<string, string | number> = {}
  const scrimStyles: Record<string, string | number> = {}
  const computed = { height: '320px', transform: 'none' }
  const sheet = {
    setStyle: vi.fn((styles: Record<string, string | number>) => Object.assign(sheetStyles, styles)),
    getComputedStyle: vi.fn(() => computed),
  }
  const scrim = { setStyle: vi.fn((styles: Record<string, string | number>) => Object.assign(scrimStyles, styles)), getComputedStyle: () => computed }
  const owner: Owner = {
    getState: () => state,
    selectComponent: selector => selector === '.ctxa-sheet' ? sheet : scrim,
    callMethod: vi.fn(),
  }
  const config = { session: 1, disabled: false, reducedMotion: false, ...settings }
  drag.configure(config, null, owner)
  return { owner, sheet, sheetStyles, scrimStyles, computed, config }
}

function event(y: number, time: number, x = 0, identifier = 1): TouchEvent {
  const touch = { identifier, pageX: x, pageY: y }
  return { timeStamp: time, touches: [touch], changedTouches: [touch] }
}

describe('bottom sheet WXS gesture', () => {
  it('initializes from the handle when the initial settings observer did not run', () => {
    const ui = create()
    delete ui.owner.getState().sheetDrag
    const start = { ...event(0, 0), currentTarget: { dataset: { dragSettings: ui.config } } }
    drag.touchstart(start, ui.owner)
    drag.touchmove({ ...event(30, 200), currentTarget: start.currentTarget }, ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 30px, 0)')
  })
  it('follows the finger entirely in the view layer, without per-move Vue calls or measurements', () => {
    const ui = create()
    drag.touchstart(event(100, 0), ui.owner)
    drag.touchmove(event(120, 100), ui.owner)
    drag.touchmove(event(140, 200), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 40px, 0)')
    expect(ui.sheetStyles.transition).toBe('none')
    expect(ui.scrimStyles.opacity).toBeCloseTo(0.875)
    expect(ui.sheet.getComputedStyle).toHaveBeenCalledTimes(1)
    expect(ui.owner.callMethod).not.toHaveBeenCalled()
  })

  it('returns a short, slow pull and restores the backdrop', () => {
    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchmove(event(40, 200), ui.owner)
    drag.touchend(event(40, 220), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 0, 0)')
    expect(ui.sheetStyles.transition).toContain('220ms')
    expect(ui.scrimStyles.opacity).toBe(1)
    expect(ui.owner.callMethod).not.toHaveBeenCalled()
  })

  it('dismisses after a sufficient pull and crosses to Vue exactly once', () => {
    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchmove(event(90, 300), ui.owner)
    drag.touchend(event(90, 320), ui.owner)
    drag.touchend(event(90, 330), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 100%, 0)')
    expect(ui.scrimStyles.opacity).toBe(0)
    expect(ui.owner.callMethod).toHaveBeenCalledExactlyOnceWith('onDragDismiss', { session: 1, duration: 220 })
  })

  it('accepts a deliberate downward flick, including displacement first seen on touchend', () => {
    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchend(event(30, 30), ui.owner)
    expect(ui.owner.callMethod).toHaveBeenCalledOnce()
  })

  it('does not mistake a tiny flick or a paused movement for dismissal', () => {
    for (const [distance, endTime] of [[10, 15], [30, 200]]) {
      const ui = create()
      drag.touchstart(event(0, 0), ui.owner)
      drag.touchmove(event(distance, 20), ui.owner)
      drag.touchend(event(distance, endTime), ui.owner)
      expect(ui.owner.callMethod).not.toHaveBeenCalled()
    }
  })

  it('stays open when the finger pushes back up before letting go', () => {
    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchmove(event(180, 200), ui.owner)
    drag.touchmove(event(140, 240), ui.owner)
    drag.touchend(event(130, 256), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 0, 0)')
    expect(ui.owner.callMethod).not.toHaveBeenCalled()
  })

  it('bounds upward resistance and never dismisses upward', () => {
    const ui = create()
    drag.touchstart(event(400, 0), ui.owner)
    drag.touchmove(event(40, 300), ui.owner)
    const offset = Number(ui.sheetStyles.transform.toString().split(',')[1].replace('px', ''))
    expect(offset).toBeGreaterThan(-24)
    expect(offset).toBeLessThan(0)
    drag.touchend(event(40, 320), ui.owner)
    expect(ui.owner.callMethod).not.toHaveBeenCalled()
  })

  it('ignores a predominantly horizontal gesture', () => {
    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchmove(event(10, 100, 100), ui.owner)
    drag.touchend(event(120, 200, 150), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 0, 0)')
    expect(ui.owner.callMethod).not.toHaveBeenCalled()
  })

  it('returns on cancellation, multi-touch, or loss of the original touch', () => {
    for (const interruption of ['cancel', 'multi', 'lost']) {
      const ui = create()
      drag.touchstart(event(0, 0), ui.owner)
      drag.touchmove(event(100, 100), ui.owner)
      if (interruption === 'cancel') {
        drag.touchcancel(event(100, 120), ui.owner)
      }
      else {
        const next = event(120, 120, 0, interruption === 'lost' ? 2 : 1)
        if (interruption === 'multi')
          next.touches.push({ identifier: 2, pageX: 0, pageY: 120 })
        drag.touchmove(next, ui.owner)
      }
      drag.touchend(event(120, 130), ui.owner)
      expect(ui.sheetStyles.transform).toBe('translate3d(0, 0, 0)')
      expect(ui.owner.callMethod).not.toHaveBeenCalled()
    }
  })

  it('keeps two component instances independent and resets a rejected close', () => {
    const first = create()
    const second = create()
    drag.touchstart(event(0, 0), first.owner)
    drag.touchend(event(120, 100), first.owner)
    drag.touchstart(event(0, 0), second.owner)
    drag.touchend(event(20, 200), second.owner)
    expect(second.owner.callMethod).not.toHaveBeenCalled()
    drag.configure({ ...first.config, session: 2 }, first.config, first.owner)
    expect(first.sheetStyles.transform).toBe('translate3d(0, 0, 0)')
    drag.touchstart(event(0, 300), first.owner)
    drag.touchend(event(120, 400), first.owner)
    expect(first.owner.callMethod).toHaveBeenLastCalledWith('onDragDismiss', { session: 2, duration: 220 })
  })

  it('preserves entrance styles on a newly mounted sheet after reopening', () => {
    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchend(event(120, 100), ui.owner)
    ui.sheet.setStyle.mockClear()
    drag.configure({ ...ui.config, session: 2 }, null, ui.owner)
    expect(ui.sheet.setStyle).not.toHaveBeenCalled()
  })

  it('takes over a return transition from its current rendered position', () => {
    const ui = create()
    ui.computed.transform = 'matrix(1, 0, 0, 1, 0, 18)'
    drag.touchstart(event(100, 0), ui.owner)
    drag.touchmove(event(120, 200), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 38px, 0)')
  })

  it('locks gesture dismissal during saving, including saves starting mid-drag', () => {
    const locked = create({ disabled: true })
    drag.touchstart(event(0, 0), locked.owner)
    drag.touchend(event(120, 100), locked.owner)
    expect(locked.owner.callMethod).not.toHaveBeenCalled()

    const ui = create()
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchmove(event(100, 100), ui.owner)
    drag.configure({ ...ui.config, disabled: true }, ui.config, ui.owner)
    drag.touchend(event(120, 120), ui.owner)
    expect(ui.sheetStyles.transform).toBe('translate3d(0, 0, 0)')
    expect(ui.owner.callMethod).not.toHaveBeenCalled()
  })

  it('keeps intentional dragging but removes settling motion under reduced motion', () => {
    const ui = create({ reducedMotion: true })
    drag.touchstart(event(0, 0), ui.owner)
    drag.touchend(event(20, 200), ui.owner)
    expect(ui.sheetStyles.transition).toContain('0ms')
    drag.touchstart(event(0, 300), ui.owner)
    drag.touchend(event(100, 500), ui.owner)
    expect(ui.owner.callMethod).toHaveBeenCalledExactlyOnceWith('onDragDismiss', { session: 1, duration: 0 })
  })
})
