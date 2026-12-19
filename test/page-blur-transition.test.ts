import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'

let usePageBlurTransition: typeof import('@/composables/usePageBlurTransition')['usePageBlurTransition']

const lifecycle = vi.hoisted(() => ({
  show: [] as Array<() => void>,
  hide: [] as Array<() => void>,
  ready: [] as Array<() => void>,
  brandPending: false,
  brandCallbacks: [] as Array<() => void>,
}))
vi.mock('@/services/brand-intro', () => ({
  isBrandIntroPending: () => lifecycle.brandPending,
  afterBrandIntro: (callback: () => void) => lifecycle.brandPending ? lifecycle.brandCallbacks.push(callback) : callback(),
}))
vi.mock('@dcloudio/uni-app', () => ({
  onShow: (callback: () => void) => lifecycle.show.push(callback),
  onHide: (callback: () => void) => lifecycle.hide.push(callback),
  onReady: (callback: () => void) => lifecycle.ready.push(callback),
}))

const renderer = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert: () => {},
  remove: () => {},
  setText: () => {},
  setElementText: () => {},
  parentNode: () => null,
  nextSibling: () => null,
  patchProp: () => {},
})
const cleanups: Array<() => void> = []
let bar: { beforeSwitch?: ReturnType<typeof usePageBlurTransition>['leave'], replayEntry?: () => void }

function mountPage(contentReady: () => boolean = () => true, menu: 'today' | 'saved' | 'learn' | 'profile' = 'today') {
  let motion!: ReturnType<typeof usePageBlurTransition>
  const app = renderer.createApp(defineComponent({
    setup() {
      motion = usePageBlurTransition(menu, contentReady)
      return () => h('view')
    },
  }))
  app.mount({})
  cleanups.push(() => app.unmount())
  const initialPhase = motion.phase.value
  lifecycle.show.at(-1)?.()
  lifecycle.ready.at(-1)?.()
  return { ...motion, initialPhase, unmount: () => app.unmount() }
}

beforeEach(async () => {
  vi.resetModules()
  ;({ usePageBlurTransition } = await import('@/composables/usePageBlurTransition'))
  vi.useFakeTimers()
  lifecycle.show.length = 0
  lifecycle.hide.length = 0
  lifecycle.ready.length = 0
  lifecycle.brandCallbacks.length = 0
  lifecycle.brandPending = false
  bar = {}
  vi.stubGlobal('getCurrentPages', () => [{ getTabBar: () => bar }])
})
afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('opt-in page blur navigation', () => {
  it('restores visible content when the menu cancels before or after exit finishes', async () => {
    const page = mountPage()
    const navigate = vi.fn()
    const cancel = page.leave(navigate)
    cancel?.()
    await nextTick()
    vi.advanceTimersByTime(1000)
    expect(navigate).not.toHaveBeenCalled()
    expect(page.phase.value).toBe('idle')
    const cancelAfterExit = page.leave(navigate)
    await nextTick()
    vi.advanceTimersByTime(300)
    expect(navigate).toHaveBeenCalledOnce()
    cancelAfterExit?.()
    expect(page.phase.value).toBe('idle')
  })
  it('restarts current-menu entry and layers with repeat motion, including during an entrance', async () => {
    const page = mountPage()
    await nextTick()
    await nextTick()
    expect(page.repeated.value).toBe(false)
    expect(bar.replayEntry).toBe(page.replay)
    for (let tap = 0; tap < 2; tap++) {
      bar.replayEntry?.()
      expect(page.phase.value).toBe('prepared')
      expect(page.repeated.value).toBe(true)
      await nextTick()
      vi.advanceTimersByTime(32)
      await nextTick()
      await nextTick()
      expect(page.motionClasses.value).toContain('ctxa-motion-enter')
      expect(page.motionClasses.value).toContain('ctxa-motion-repeat')
    }
    vi.advanceTimersByTime(399)
    expect(page.phase.value).toBe('enter')
    vi.advanceTimersByTime(1)
    expect(page.phase.value).toBe('idle')
    page.replay()
    await nextTick()
    lifecycle.hide.at(-1)?.()
    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(page.phase.value).toBe('prepared')
    expect(bar.replayEntry).toBeUndefined()
  })

  it('replays on returning to a cached page and detaches the native bridge on hide', async () => {
    const page = mountPage()
    expect(page.initialPhase).toBe('prepared')
    await nextTick()
    await nextTick()
    expect(page.phase.value).toBe('enter')
    expect(page.repeated.value).toBe(false)
    expect(bar.beforeSwitch).toBe(page.leave)
    vi.advanceTimersByTime(830)
    expect(page.phase.value).toBe('enter')
    vi.advanceTimersByTime(20)
    expect(page.phase.value).toBe('idle')
    lifecycle.hide.at(-1)?.()
    expect(page.phase.value).toBe('prepared')
    expect(bar.beforeSwitch).toBeUndefined()
    lifecycle.show.at(-1)?.()
    await nextTick()
    expect(page.phase.value).toBe('enter')
    expect(page.repeated.value).toBe(true)
    expect(page.motionClasses.value).toContain('ctxa-motion-repeat')
    expect(bar.beforeSwitch).toBe(page.leave)
    await nextTick()
    vi.advanceTimersByTime(399)
    expect(page.phase.value).toBe('enter')
    vi.advanceTimersByTime(1)
    expect(page.phase.value).toBe('idle')
  })

  it('waits for exit, ignores rapid repeat taps, and restores after a failed navigation', async () => {
    const page = mountPage()
    const navigate = vi.fn()
    const duplicate = vi.fn()
    page.leave(navigate)
    page.leave(duplicate)
    await nextTick()
    expect(page.phase.value).toBe('exit')
    vi.advanceTimersByTime(299)
    expect(navigate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(navigate).toHaveBeenCalledOnce()
    expect(duplicate).not.toHaveBeenCalled()
    navigate.mock.lastCall?.[0]()
    expect(page.phase.value).toBe('idle')
    page.leave(duplicate)
    await nextTick()
    vi.advanceTimersByTime(300)
    expect(duplicate).toHaveBeenCalledOnce()
  })

  it.each(['hide', 'unmount'] as const)('cancels pending navigation on %s', async (event) => {
    const page = mountPage()
    const navigate = vi.fn()
    page.leave(navigate)
    await nextTick()
    if (event === 'hide')
      lifecycle.hide.at(-1)?.()
    else
      page.unmount()
    vi.advanceTimersByTime(1000)
    expect(navigate).not.toHaveBeenCalled()
    expect(page.phase.value).toBe('prepared')
    expect(bar.beforeSwitch).toBeUndefined()
  })

  it('waits for the content shell instead of spending the entrance behind the session gate', async () => {
    const ready = ref(false)
    const page = mountPage(() => ready.value)
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(page.phase.value).toBe('prepared')
    ready.value = true
    await nextTick()
    await nextTick()
    expect(page.phase.value).toBe('enter')
    await nextTick()
    vi.advanceTimersByTime(850)
    expect(page.phase.value).toBe('idle')
    // Later gate/data updates must not replay the page choreography.
    ready.value = false
    await nextTick()
    ready.value = true
    await nextTick()
    expect(page.phase.value).toBe('idle')
  })

  it('does not start a queued entrance after the page has hidden', async () => {
    const page = mountPage()
    lifecycle.hide.at(-1)?.()
    await nextTick()
    vi.advanceTimersByTime(1000)
    expect(page.phase.value).toBe('prepared')
    expect(bar.beforeSwitch).toBeUndefined()
  })

  it('skips the animation and navigation delay with reduced motion', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    const page = mountPage()
    await nextTick()
    expect(page.phase.value).toBe('idle')
    const navigate = vi.fn()
    page.leave(navigate)
    await nextTick()
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('keeps first visits independent, and remembers a menu after its page is recreated', async () => {
    const first = mountPage()
    await nextTick()
    expect(first.repeated.value).toBe(false)
    first.unmount()
    const other = mountPage(() => true, 'saved')
    await nextTick()
    expect(other.repeated.value).toBe(false)
    other.unmount()
    const returned = mountPage()
    await nextTick()
    expect(returned.repeated.value).toBe(true)
    const navigate = vi.fn()
    returned.leave(navigate)
    await nextTick()
    vi.advanceTimersByTime(159)
    expect(navigate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('reserves the first entrance for after the brand curtain finishes', async () => {
    lifecycle.brandPending = true
    const page = mountPage()
    await nextTick()
    vi.advanceTimersByTime(3000)
    expect(page.phase.value).toBe('prepared')
    lifecycle.brandPending = false
    lifecycle.brandCallbacks.splice(0).forEach(callback => callback())
    await nextTick()
    await nextTick()
    expect(page.phase.value).toBe('enter')
    expect(page.repeated.value).toBe(false)
    vi.advanceTimersByTime(849)
    expect(page.phase.value).toBe('enter')
    vi.advanceTimersByTime(1)
    expect(page.phase.value).toBe('idle')
  })
})
