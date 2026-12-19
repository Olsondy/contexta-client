import type { LearningDataSnapshot } from '../src/data/learning'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import { progressDrawerCount, progressDrawerOpen, progressDrawerRequested } from '../src/composables/progressDrawer'
import { useSessionShortcut } from '../src/composables/useSessionShortcut'
import { wordCardEntry, wordCardEntryPending } from '../src/composables/wordCardEntry'
import { showToast } from '../src/services/toast'

const lifecycle = vi.hoisted(() => ({ show: [] as Array<() => void>, hide: [] as Array<() => void> }))
vi.mock('@dcloudio/uni-app', () => ({
  onShow: (fn: () => void) => lifecycle.show.push(fn),
  onHide: (fn: () => void) => lifecycle.hide.push(fn),
}))
const currentAccount = ref<{ id: string } | null>({ id: 'account-a' })
const sessionConfirmation = ref('confirmed')
const isAuthenticated = ref(true)
const requestLoginPrompt = vi.fn()
const snapshot = ref<Pick<LearningDataSnapshot, 'wordTracks' | 'activeWordbookId'> & Partial<Pick<LearningDataSnapshot, 'ready' | 'wordbooks'>>>({ wordTracks: [], activeWordbookId: 'toefl' })
vi.mock('@/stores/account', () => ({ useAccountStore: () => ({ currentAccount, sessionConfirmation, isAuthenticated, privacyRequired: ref(false), requestLoginPrompt }) }))
vi.mock('@/data/learning', () => ({ useLearningData: () => ({}) }))
vi.mock('@/composables/useLearningSnapshot', () => ({ useLearningSnapshot: () => snapshot }))
vi.mock('@/services/toast', () => ({ showToast: vi.fn() }))
const navigate = vi.fn()
const switchTab = vi.fn()
const renderer = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert() {},
  remove() {},
  setText() {},
  setElementText() {},
  patchProp() {},
  parentNode: () => null,
  nextSibling: () => null,
})
const cleanups: Array<() => void> = []
function mount(home = true) {
  let shortcut!: ReturnType<typeof useSessionShortcut>
  const app = renderer.createApp(defineComponent({
    setup() {
      shortcut = useSessionShortcut(true, home)
      return () => h('view')
    },
  }))
  app.mount({})
  cleanups.push(() => app.unmount())
  return shortcut
}
async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
}
beforeEach(() => {
  vi.clearAllMocks()
  lifecycle.show.length = 0
  lifecycle.hide.length = 0
  wordCardEntry.value = { accountId: 'account-a', wordbookId: 'toefl', word: 'prized', label: '开始学习', blocked: false }
  wordCardEntryPending.value = null
  currentAccount.value = { id: 'account-a' }
  sessionConfirmation.value = 'confirmed'
  isAuthenticated.value = true
  snapshot.value = { wordTracks: [{ wordbookId: 'toefl', word: 'prized', availability: 'available' }] as LearningDataSnapshot['wordTracks'], activeWordbookId: 'toefl' }
  progressDrawerOpen.value = false
  progressDrawerRequested.value = false
  progressDrawerCount.value = null
  vi.stubGlobal('uni', { navigateTo: navigate, switchTab, reLaunch: vi.fn() })
})
afterEach(() => {
  cleanups.splice(0).forEach(fn => fn())
  vi.unstubAllGlobals()
})

describe('dock centre button (progress drawer)', () => {
  it('stays in the dock after logout and leads to login on 我的', async () => {
    currentAccount.value = null
    isAuthenticated.value = false
    sessionConfirmation.value = 'not-required'
    const shortcut = mount()
    await flush()
    expect(shortcut.available.value).toBe(true)
    expect(shortcut.label.value).toBe('登录后练习')
    await shortcut.resume()
    expect(requestLoginPrompt).toHaveBeenCalledOnce()
    expect(switchTab.mock.lastCall?.[0].url).toBe('/pages/profile/index')
    expect(progressDrawerOpen.value).toBe(false)
  })

  it('toggles the drawer on the learning home and shows close while open', async () => {
    const shortcut = mount(true)
    await flush()
    expect(shortcut.available.value).toBe(true)
    await shortcut.resume()
    expect(progressDrawerOpen.value).toBe(true)
    expect(shortcut.open.value).toBe(true)
    expect(shortcut.label.value).toBe('收起练习进度')
    await shortcut.resume()
    expect(progressDrawerOpen.value).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('folds away once the content is known to hold no word, and comes back with words', async () => {
    const words = snapshot.value.wordTracks
    snapshot.value = { ready: true, wordbooks: [], wordTracks: [], activeWordbookId: null }
    const home = mount(true)
    const other = mount(false)
    await flush()
    expect(home.available.value).toBe(false)
    expect(other.available.value).toBe(false)
    await home.resume()
    await other.resume()
    expect(progressDrawerOpen.value).toBe(false)
    expect(progressDrawerRequested.value).toBe(false)
    expect(switchTab).not.toHaveBeenCalled()
    snapshot.value = { ready: true, wordTracks: words, activeWordbookId: 'toefl' }
    await flush()
    expect(home.available.value).toBe(true)
  })

  it('keeps its place while the learning content is still unknown', async () => {
    snapshot.value = { ready: false, wordTracks: [], activeWordbookId: null }
    const shortcut = mount(false)
    await flush()
    expect(shortcut.available.value).toBe(true)
  })

  it('on other tabs switches to the home and asks it to open the drawer', async () => {
    const shortcut = mount(false)
    await flush()
    await shortcut.resume()
    expect(progressDrawerRequested.value).toBe(true)
    expect(progressDrawerOpen.value).toBe(false)
    expect(switchTab.mock.lastCall?.[0].url).toBe('/pages/index')
    expect(shortcut.open.value).toBe(false)
  })

  it('forgets the request when switching fails', async () => {
    switchTab.mockImplementationOnce(options => options.fail())
    const shortcut = mount(false)
    await flush()
    await shortcut.resume()
    expect(progressDrawerRequested.value).toBe(false)
    expect(showToast).toHaveBeenCalled()
  })

  it('shows the badge count only for the account that owns it', async () => {
    const shortcut = mount()
    await flush()
    progressDrawerCount.value = { accountId: 'account-a', count: 3 }
    expect(shortcut.count.value).toBe(3)
    expect(shortcut.label.value).toBe('练习进度，3 个单词未做完')
    progressDrawerCount.value = { accountId: 'account-b', count: 5 }
    expect(shortcut.count.value).toBe(0)
  })

  it('does nothing on a hidden page and closes the drawer when the account changes', async () => {
    const shortcut = mount()
    await flush()
    lifecycle.hide.forEach(fn => fn())
    await shortcut.resume()
    expect(progressDrawerOpen.value).toBe(false)
    lifecycle.show.forEach(fn => fn())
    await shortcut.resume()
    expect(progressDrawerOpen.value).toBe(true)
    currentAccount.value = { id: 'account-b' }
    await flush()
    expect(progressDrawerOpen.value).toBe(false)
  })
})
