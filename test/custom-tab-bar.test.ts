import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

interface TabBarState {
  selected: number
  selectionAnimating: boolean
  popIndex: number
  theme: string
  hidden: boolean
  resumeAvailable: boolean
  resumePending: boolean
  resumeCollapsing: boolean
  resumeBusy: boolean
  resumeOpen: boolean
  resumeCount: number
  items: Array<{ pagePath: string, iconPath: string, selectedIconPath: string }>
}

interface TabBarMethods {
  update: (value: Partial<TabBarState>) => void
  syncFromHost: () => void
  switchTab: (event: { currentTarget: { dataset: { index: number } } }) => void
  onSelectionAnimationEnd: (event?: { detail: { animationName: string } }) => void
  finishSelection: () => void
  commitSwitch: () => void
  cancelSwitch: (restore?: boolean) => void
  resume: () => void
}

interface TabBarInstance extends TabBarMethods {
  data: TabBarState
  setData: (value: Partial<TabBarState>, callback?: () => void) => void
  onResume?: () => void
  beforeSwitch?: (ready: () => void) => (() => void) | undefined
}

interface TabBarDefinition {
  data: TabBarState
  methods: TabBarMethods
  pageLifetimes: { show: (this: TabBarInstance) => void, hide: (this: TabBarInstance) => void }
  lifetimes: { attached: (this: TabBarInstance) => void, detached: (this: TabBarInstance) => void }
}

function mountNativeBar(options = { route: 'pages/index', theme: 'light' as 'light' | 'dark' }) {
  let route = options.route
  let preference = options.theme
  let definition: TabBarDefinition | undefined
  const switchTab = vi.fn()
  const renders: Array<() => void> = []
  const ticks: Array<() => void> = []
  runInNewContext(readFileSync(new URL('../src/custom-tab-bar/index.js', import.meta.url), 'utf8'), {
    setTimeout,
    clearTimeout,
    require: (path: string) => {
      if (!/^\.\/[\w.-]+\.js$/.test(path))
        throw new Error('Native WeChat require must load a JavaScript module')
      const module = { exports: {} }
      runInNewContext(readFileSync(new URL(path, new URL('../src/custom-tab-bar/', import.meta.url)), 'utf8'), { module })
      return module.exports
    },
    Component: (value: TabBarDefinition) => definition = value,
    getCurrentPages: () => [{ route }],
    wx: {
      getStorageSync: () => ({ theme: preference }),
      getAppBaseInfo: () => ({ theme: 'light' }),
      nextTick: (callback: () => void) => ticks.push(callback),
      switchTab,
    },
  })
  if (!definition)
    throw new Error('custom-tab-bar component was not registered')
  const component = definition
  function createInstance() {
    const instance = {
      data: structuredClone(component.data),
      setData(value: Partial<TabBarState>, callback?: () => void) {
        Object.assign(this.data, value)
        if (callback)
          renders.push(callback)
      },
    } as TabBarInstance
    Object.assign(instance, Object.fromEntries(
      Object.entries(component.methods).map(([key, method]) => [key, method.bind(instance)]),
    ))
    component.lifetimes.attached.call(instance)
    return instance
  }
  const instance = createInstance()
  const render = () => renders.splice(0).forEach(callback => callback())
  const tick = () => ticks.splice(0).forEach(callback => callback())
  return {
    instance,
    switchTab,
    render,
    tick,
    startSelection: () => {
      render()
      tick()
    },
    click: (index: number) => instance.switchTab({ currentTarget: { dataset: { index } } }),
    reveal: () => instance.update({ selected: instance.data.selected, theme: options.theme, hidden: false }),
    hide: () => component.pageLifetimes.hide.call(instance),
    detach: () => component.lifetimes.detached.call(instance),
    detachInstance: (target: TabBarInstance) => component.lifetimes.detached.call(target),
    setRoute: (value: string) => route = value,
    setPreference: (value: 'light' | 'dark') => preference = value,
    cachePage: (pageRoute: string) => {
      const previousRoute = route
      route = pageRoute
      const cached = createInstance()
      cached.update({ selected: cached.data.selected, theme: preference, hidden: false })
      route = previousRoute
      return cached
    },
    show: (target = instance) => component.pageLifetimes.show.call(target),
  }
}

describe('wechat custom tab bar', () => {
  it('positions a cached destination bar before switchTab can expose its previous selection', () => {
    const bar = mountNativeBar()
    bar.reveal()
    const cached = bar.cachePage('pages/profile/index')
    // The profile bar still displays the menu selected when it last left for Learn.
    cached.update({ selected: 1, theme: 'light', hidden: false })
    bar.switchTab.mockImplementation(() => {
      expect(cached.data).toMatchObject({ selected: 3, selectionAnimating: false })
    })
    bar.click(3)
    bar.startSelection()
    bar.instance.onSelectionAnimationEnd()
    expect(bar.switchTab).toHaveBeenCalledOnce()
    bar.switchTab.mock.lastCall?.[0].success()
    bar.setRoute('pages/profile/index')
    bar.show(cached)
    expect(cached.data).toMatchObject({ selected: 3, selectionAnimating: false })
  })

  it('restores native route selection on show even without a Vue page update', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.instance.update({ selected: 3, theme: 'light', hidden: false })
    bar.show()
    expect(bar.instance.data).toMatchObject({ selected: 1, selectionAnimating: false })
  })

  it('restores each cached route after a failed switch and stops updating detached bars', () => {
    const bar = mountNativeBar()
    bar.reveal()
    const cached = bar.cachePage('pages/profile/index')
    const detached = bar.cachePage('pages/saved/index')
    // Keep this instance outside the native registry after it is unloaded.
    const selectedBeforeDetach = detached.data.selected
    bar.detachInstance(detached)
    bar.click(3)
    bar.startSelection()
    expect(cached.data.selected).toBe(3)
    expect(detached.data.selected).toBe(selectedBeforeDetach)
    bar.instance.onSelectionAnimationEnd()
    bar.switchTab.mock.lastCall?.[0].fail()
    expect(bar.instance.data.selected).toBe(1)
    bar.setRoute('pages/profile/index')
    bar.show(cached)
    expect(cached.data).toMatchObject({ selected: 3, selectionAnimating: false })
  })

  it.each(['slide', 'exit'] as const)('waits for both motions when %s finishes first', (first) => {
    const bar = mountNativeBar()
    bar.reveal()
    let exitReady!: () => void
    const cancelExit = vi.fn()
    bar.instance.beforeSwitch = (ready) => {
      exitReady = ready
      return cancelExit
    }
    bar.click(3)
    bar.startSelection()
    if (first === 'slide')
      bar.instance.onSelectionAnimationEnd()
    else
      exitReady()
    expect(bar.switchTab).not.toHaveBeenCalled()
    if (first === 'slide')
      exitReady()
    else
      bar.instance.onSelectionAnimationEnd()
    expect(bar.switchTab).toHaveBeenCalledOnce()
    bar.switchTab.mock.lastCall?.[0].fail()
    expect(cancelExit).toHaveBeenCalledOnce()
    expect(bar.instance.data.selected).toBe(1)
  })

  it('cancels page exit when a modal hides the menu and ignores its queued completion', () => {
    const bar = mountNativeBar()
    bar.reveal()
    let exitReady!: () => void
    const cancelExit = vi.fn()
    bar.instance.beforeSwitch = (ready) => {
      exitReady = ready
      return cancelExit
    }
    bar.click(3)
    bar.startSelection()
    bar.instance.update({ hidden: true, selected: 1, theme: 'light' })
    expect(cancelExit).toHaveBeenCalledOnce()
    exitReady()
    vi.runAllTimers()
    expect(bar.switchTab).not.toHaveBeenCalled()
  })
  it('pops only the tapped target and navigates only after its animation ends', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.click(3)
    expect(bar.instance.data).toMatchObject({ selected: 1, selectionAnimating: true })
    bar.render()
    expect(bar.instance.data.selected).toBe(1)
    expect(bar.instance.data.popIndex).toBe(-1)
    bar.tick()
    expect(bar.instance.data).toMatchObject({ selected: 3, popIndex: 3 })
    vi.advanceTimersByTime(360)
    expect(bar.switchTab).not.toHaveBeenCalled()
    bar.instance.onSelectionAnimationEnd({ detail: { animationName: 'ctxa-tab-fold-1' } })
    expect(bar.switchTab).not.toHaveBeenCalled()
    bar.instance.onSelectionAnimationEnd({ detail: { animationName: 'ctxa-tab-select' } })
    expect(bar.switchTab).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: '/pages/profile/index' }))
    bar.instance.onSelectionAnimationEnd()
    vi.advanceTimersByTime(100)
    expect(bar.switchTab).toHaveBeenCalledOnce()
  })

  it('falls back once when no animationend is delivered', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.click(0)
    bar.startSelection()
    vi.advanceTimersByTime(399)
    expect(bar.switchTab).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(bar.switchTab).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: '/pages/saved/index' }))
    bar.instance.onSelectionAnimationEnd()
    expect(bar.switchTab).toHaveBeenCalledOnce()
  })

  it('keeps the destination during async page updates and restores the source after failure', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.click(3)
    bar.startSelection()
    bar.instance.update({ selected: 1, theme: 'dark', hidden: false })
    expect(bar.instance.data).toMatchObject({ selected: 3, selectionAnimating: true })
    bar.instance.onSelectionAnimationEnd()
    bar.switchTab.mock.lastCall?.[0].fail()
    expect(bar.instance.data).toMatchObject({ selected: 1, selectionAnimating: false })
    bar.click(0)
    bar.startSelection()
    bar.instance.onSelectionAnimationEnd()
    expect(bar.switchTab).toHaveBeenCalledTimes(2)
  })

  it('rejects same-tab and repeated clicks, then ignores late callbacks from a previous navigation', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.click(1)
    bar.startSelection()
    expect(bar.instance.data.selectionAnimating).toBe(false)
    bar.click(3)
    bar.click(0)
    bar.startSelection()
    expect(bar.instance.data.selected).toBe(3)
    bar.instance.onSelectionAnimationEnd()
    const first = bar.switchTab.mock.lastCall![0]
    bar.click(0)
    expect(bar.switchTab).toHaveBeenCalledOnce()
    first.success()
    bar.click(0)
    bar.startSelection()
    first.fail()
    expect(bar.instance.data.selected).toBe(0)
    bar.instance.onSelectionAnimationEnd()
    expect(bar.switchTab).toHaveBeenCalledTimes(2)
  })

  it.each(['overlay', 'hide', 'detach'] as const)('cancels an active slide on %s without navigating later', (reason) => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.click(3)
    bar.startSelection()
    if (reason === 'overlay')
      bar.instance.update({ selected: 1, theme: 'light', hidden: true })
    else
      bar[reason]()
    vi.runAllTimers()
    bar.instance.onSelectionAnimationEnd()
    expect(bar.switchTab).not.toHaveBeenCalled()
  })

  it('invalidates pending render callbacks when the page hides before movement starts', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.click(3)
    bar.hide()
    bar.startSelection()
    vi.runAllTimers()
    expect(bar.switchTab).not.toHaveBeenCalled()
    expect(bar.instance.data).toMatchObject({ selected: 1, selectionAnimating: false })
  })

  it('restores a cached page directly and keeps the correct theme', () => {
    const bar = mountNativeBar({ route: 'pages/saved/index', theme: 'dark' })
    expect(bar.instance.data.hidden).toBe(true)
    bar.click(3)
    expect(bar.instance.data.selectionAnimating).toBe(false)
    bar.reveal()
    bar.click(3)
    bar.startSelection()
    bar.instance.onSelectionAnimationEnd()
    bar.hide()
    bar.switchTab.mock.lastCall?.[0].success()
    bar.setRoute('pages/saved/index')
    bar.setPreference('light')
    bar.instance.syncFromHost()
    expect(bar.instance.data).toMatchObject({ selected: 0, selectionAnimating: false, theme: 'light' })
    expect(bar.instance.data.items[0]?.iconPath).toBe('/static/tabbar/heart-light.png')
  })

  it('blocks the shortcut during a slide and releases the navigation lock if callbacks are lost', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.instance.update({ selected: 1, theme: 'light', resumeAvailable: true })
    const resume = vi.fn()
    bar.instance.onResume = resume
    bar.click(3)
    bar.startSelection()
    bar.instance.resume()
    expect(resume).not.toHaveBeenCalled()
    bar.instance.onSelectionAnimationEnd()
    vi.advanceTimersByTime(2000)
    bar.instance.resume()
    expect(resume).toHaveBeenCalledOnce()
  })

  it('shows the progress drawer state on the centre button: badge, then close while open', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.instance.update({ selected: 1, theme: 'light', resumeAvailable: true, resumeCount: 3 })
    expect(bar.instance.data).toMatchObject({ resumeOpen: false, resumeCount: 3 })
    const resume = vi.fn()
    bar.instance.onResume = resume
    bar.instance.resume()
    expect(resume).toHaveBeenCalledOnce()
    bar.instance.update({ selected: 1, theme: 'light', resumeOpen: true })
    expect(bar.instance.data).toMatchObject({ resumeOpen: true, resumeCount: 3, resumeAvailable: true })
    bar.instance.resume()
    expect(resume).toHaveBeenCalledTimes(2)
  })

  it('holds the shortcut place while the card is unknown, without blocking tabs', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.instance.update({ selected: 1, theme: 'light', resumePending: true })
    const resume = vi.fn()
    bar.instance.onResume = resume
    // A tap while pending reaches the page, which only explains the wait.
    bar.instance.resume()
    expect(resume).toHaveBeenCalledOnce()
    expect(bar.instance.data).toMatchObject({ resumePending: true, resumeAvailable: false, resumeCollapsing: false })
    // Arrival keeps the held slot; nothing folds or reflows.
    bar.instance.update({ selected: 1, theme: 'light', resumePending: false, resumeAvailable: true })
    expect(bar.instance.data.resumeCollapsing).toBe(false)
    bar.instance.resume()
    expect(resume).toHaveBeenCalledTimes(2)
    bar.click(3)
    bar.startSelection()
    expect(bar.instance.data.selected).toBe(3)
  })

  it('folds a held slot back once when it is confirmed empty, and never for a bar that held none', () => {
    const bar = mountNativeBar()
    bar.reveal()
    bar.instance.update({ selected: 1, theme: 'light', resumePending: true })
    bar.instance.update({ selected: 1, theme: 'light', resumePending: false })
    expect(bar.instance.data.resumeCollapsing).toBe(true)
    vi.advanceTimersByTime(400)
    expect(bar.instance.data.resumeCollapsing).toBe(false)

    // A tab tap during the fold ends it, so the fold never restarts from the new selection.
    bar.instance.update({ selected: 1, theme: 'light', resumePending: true })
    bar.instance.update({ selected: 1, theme: 'light', resumePending: false })
    bar.click(3)
    bar.render()
    expect(bar.instance.data.resumeCollapsing).toBe(false)

    const plain = mountNativeBar()
    plain.reveal()
    plain.instance.update({ selected: 1, theme: 'light', resumePending: false, resumeAvailable: false })
    expect(plain.instance.data.resumeCollapsing).toBe(false)
  })
})
