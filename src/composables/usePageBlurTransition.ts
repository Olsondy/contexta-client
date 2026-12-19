import type { InjectionKey } from 'vue'
import type { PrimaryNavId } from '@/types/navigation'
import { onHide, onReady, onShow } from '@dcloudio/uni-app'
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { afterBrandIntro, isBrandIntroPending } from '@/services/brand-intro'
import { pageMotion } from '@/styles/page-motion'

type Navigate = (onFailure: () => void) => void
type BeforeLeave = (navigate: Navigate) => (() => void) | undefined

export const pageBlurLeaveKey: InjectionKey<BeforeLeave> = Symbol('page-blur-leave')
export const pageBlurReplayKey: InjectionKey<() => void> = Symbol('page-blur-replay')

interface TransitionTabBar {
  beforeSwitch?: BeforeLeave
  replayEntry?: () => void
}

// Presentation history only: reset on a fresh app launch, survive H5 reLaunch/page recreation.
const visitedMenus = new Set<PrimaryNavId>()

/** Menu pages share the same entry/exit choreography, independently of their data refresh. */
export function usePageBlurTransition(menu: PrimaryNavId, contentReady: () => boolean = () => true) {
  // Both a new page and its cached snapshot must be concealed before onShow reaches the view.
  const phase = ref<'prepared' | 'idle' | 'enter' | 'exit'>('prepared')
  const repeated = ref(visitedMenus.has(menu))
  const brandReady = ref(!isBrandIntroPending())
  const motionAllowed = !reduceMotion()
  const motionClasses = computed(() => [
    repeated.value ? 'ctxa-motion-repeat' : '',
    phase.value === 'prepared' ? '' : `ctxa-motion-${phase.value}`,
  ])
  let active = false
  let mounted = false
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let hostBar: TransitionTabBar | undefined

  function clearTimer() {
    if (timer)
      clearTimeout(timer)
    timer = undefined
  }

  function reduceMotion() {
    // #ifdef H5
    if (typeof window !== 'undefined')
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // #endif
    return false
  }

  function restore() {
    clearTimer()
    phase.value = 'idle'
  }

  async function enter() {
    if (!active || !mounted || !brandReady.value || !contentReady() || phase.value !== 'prepared')
      return
    const request = revision
    await nextTick()
    if (!active || request !== revision || !contentReady() || phase.value !== 'prepared')
      return
    phase.value = reduceMotion() ? 'idle' : 'enter'
    visitedMenus.add(menu)
    await nextTick()
    if (active && request === revision && phase.value === 'enter') {
      const motion = pageMotion[repeated.value ? 'repeat' : 'first']
      // Layers are capped at index 7; allow the last layer to finish before removing animation.
      timer = setTimeout(restore, motion.layer + 7 * motion.stagger + 20)
    }
  }

  function leave(navigate: Navigate) {
    if (!active || phase.value === 'exit')
      return

    clearTimer()
    phase.value = 'exit'
    const request = ++revision
    // Flush the class before starting the clock; no browser rendering APIs are required.
    void nextTick(() => {
      if (!active || request !== revision)
        return
      const commit = () => {
        timer = undefined
        if (active && request === revision) {
          try {
            navigate(() => {
              if (active && request === revision)
                restore()
            })
          }
          catch {
            restore()
          }
        }
      }
      if (reduceMotion())
        commit()
      else
        timer = setTimeout(commit, pageMotion[repeated.value ? 'repeat' : 'first'].exit)
    })
    // The menu can cancel while a modal opens or while its own slider is still moving.
    return () => {
      if (active && request === revision) {
        revision++
        restore()
      }
    }
  }

  function replay() {
    if (!active || !mounted || !brandReady.value || !contentReady() || phase.value === 'exit')
      return
    clearTimer()
    const request = ++revision
    repeated.value = visitedMenus.has(menu)
    phase.value = 'prepared'
    // Allow the native view to remove the animation before reapplying the same class.
    void nextTick(() => {
      if (!active || request !== revision)
        return
      timer = setTimeout(() => {
        timer = undefined
        if (active && request === revision)
          void enter()
      }, reduceMotion() ? 0 : 32)
    })
  }

  function bindHost() {
    // #ifdef MP-WEIXIN
    if (!active)
      return
    const pages = getCurrentPages()
    const page = pages[pages.length - 1] as unknown as { getTabBar?: () => TransitionTabBar } | undefined
    hostBar = page?.getTabBar?.()
    if (hostBar) {
      hostBar.beforeSwitch = leave
      hostBar.replayEntry = replay
    }
    // #endif
  }

  function hide() {
    active = false
    revision++
    clearTimer()
    phase.value = 'prepared'
    repeated.value = visitedMenus.has(menu)
    if (hostBar?.beforeSwitch === leave)
      delete hostBar.beforeSwitch
    if (hostBar?.replayEntry === replay)
      delete hostBar.replayEntry
    hostBar = undefined
  }

  provide(pageBlurLeaveKey, leave)
  provide(pageBlurReplayKey, replay)
  onShow(() => {
    active = true
    revision++
    clearTimer()
    phase.value = 'prepared'
    void enter()
    void nextTick(bindHost)
  })
  onMounted(() => {
    mounted = true
    afterBrandIntro(() => {
      brandReady.value = true
      void enter()
    })
    void enter()
  })
  onReady(bindHost)
  watch(contentReady, () => void enter(), { flush: 'post' })
  onHide(hide)
  onUnmounted(hide)

  return { phase, leave, replay, motionClasses, motionAllowed, repeated }
}
