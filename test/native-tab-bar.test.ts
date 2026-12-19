import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'

const lifecycle = vi.hoisted(() => ({
  show: [] as Array<() => void>,
  hide: [] as Array<() => void>,
}))

vi.mock('@dcloudio/uni-app', () => ({
  onShow: (callback: () => void) => lifecycle.show.push(callback),
  onHide: (callback: () => void) => lifecycle.hide.push(callback),
}))

const mode = ref<'light' | 'dark'>('light')
vi.mock('@/stores/preferences', () => ({
  usePreferenceStore: () => ({ resolvedTheme: mode }),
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

const tabBar = { update: vi.fn() }
const cleanups: Array<() => void> = []

async function mountPage(activeNav: 'saved' | 'learn' | 'profile' | null = 'learn') {
  const { provideNativeTabBar, useNativeTabBarOverlay } = await import('@/composables/useNativeTabBar')
  const sheetOpen = ref(false)
  const confirmationOpen = ref(false)
  const globallyHidden = ref(false)
  const Overlay = defineComponent({
    setup() {
      useNativeTabBarOverlay(() => sheetOpen.value)
      useNativeTabBarOverlay(() => confirmationOpen.value)
      return () => h('view')
    },
  })
  const Page = defineComponent({
    setup() {
      provideNativeTabBar(activeNav ?? undefined, globallyHidden)
      return () => h(Overlay)
    },
  })
  const app = renderer.createApp(Page)
  app.mount({})
  cleanups.push(() => app.unmount())
  return { sheetOpen, confirmationOpen, globallyHidden, show: lifecycle.show.at(-1), hide: lifecycle.hide.at(-1) }
}

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  lifecycle.show.length = 0
  lifecycle.hide.length = 0
  mode.value = 'light'
  vi.stubGlobal('getCurrentPages', () => [{ getTabBar: () => tabBar }])
})

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
})

describe('native tab bar ownership', () => {
  it('keeps page mounting usable when a host navigation API throws', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    tabBar.update.mockImplementationOnce(() => {
      throw new Error('host tabBar unavailable')
    })
    try {
      const page = await mountPage()
      expect(warning).toHaveBeenCalledWith('[Contexta] Native tabBar update failed; page rendering continues.')
      page.show?.()
      expect(tabBar.update).toHaveBeenCalledWith({ selected: 1, theme: 'light', hidden: false })
    }
    finally {
      warning.mockRestore()
    }
  })

  it('syncs the selected tab and resolved theme on mount and theme changes', async () => {
    const first = await mountPage()
    expect(tabBar.update).toHaveBeenCalledWith({ selected: 1, theme: 'light', hidden: false })
    first.hide?.()
    await mountPage('saved')
    expect(tabBar.update).toHaveBeenCalledWith({ selected: 0, theme: 'light', hidden: false })

    mode.value = 'dark'
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 0, theme: 'dark', hidden: false })
  })

  it('restores the bar only after all overlapping modal surfaces close', async () => {
    const page = await mountPage()
    page.sheetOpen.value = true
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: true })
    page.confirmationOpen.value = true
    page.sheetOpen.value = false
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: true })
    page.confirmationOpen.value = false
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: false })
  })

  it('hides the bar while the global session gate owns the screen', async () => {
    const page = await mountPage()
    page.globallyHidden.value = true
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: true })
    page.globallyHidden.value = false
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: false })
  })

  it('ignores changes in hidden cached pages and restores their modal state on return', async () => {
    const first = await mountPage()
    first.hide?.()
    const second = await mountPage()
    first.sheetOpen.value = true
    await nextTick()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: false })
    second.hide?.()
    first.show?.()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: true })
    first.hide?.()
    second.show?.()
    expect(tabBar.update).toHaveBeenLastCalledWith({ selected: 1, theme: 'light', hidden: false })
  })

  it('does not show a primary navigation bar on non-tab pages', async () => {
    const page = await mountPage(null)
    page.sheetOpen.value = true
    await nextTick()
    expect(tabBar.update).not.toHaveBeenCalled()
  })
})
