import type { InjectionKey, Ref } from 'vue'
import type { PrimaryNavId } from '@/types/navigation'
import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, inject, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { usePreferenceStore } from '@/stores/preferences'

const overlayCountKey: InjectionKey<Ref<number>> = Symbol('native-tab-bar-overlays')
const dockHiddenKey: InjectionKey<Ref<boolean>> = Symbol('floating-dock-hidden')

export function useDockVisibility() {
  return inject(dockHiddenKey, ref(false))
}

interface Shortcut {
  available: Ref<boolean>
  pending: Ref<boolean>
  busy: Ref<boolean>
  label: Ref<string>
  /** The progress drawer is open (the button shows close). */
  open?: Ref<boolean>
  /** Unfinished groups, shown as a badge when above zero. */
  count?: Ref<number>
  resume: () => Promise<void>
}

const tabIndex: Record<PrimaryNavId, number> = { saved: 0, learn: 1, today: 2, profile: 3 }

interface CustomTabBar {
  update: (state: { selected: number, theme: 'light' | 'dark', hidden: boolean, resumeAvailable?: boolean, resumePending?: boolean, resumeBusy?: boolean, resumeLabel?: string, resumeOpen?: boolean, resumeCount?: number }) => void
  onResume?: () => void
}

/** Each tab page owns its overlays; hidden cached pages must not update the host bar. */
export function provideNativeTabBar(activeNav?: PrimaryNavId, globallyHidden: Ref<boolean> = ref(false), shortcut?: Shortcut) {
  const overlays = ref(0)
  provide(overlayCountKey, overlays)
  provide(dockHiddenKey, computed(() => globallyHidden.value || overlays.value > 0))
  // #ifdef MP-WEIXIN
  if (!activeNav)
    return

  const selectedIndex = tabIndex[activeNav]
  const active = ref(false)
  const preferences = usePreferenceStore()

  function sync() {
    if (!active.value)
      return

    try {
      syncHostBar()
    }
    catch {
      // Host chrome failures must not abort page mounting.
      console.warn('[Contexta] Native tabBar update failed; page rendering continues.')
    }
  }

  function syncHostBar() {
    const pages = getCurrentPages()
    const currentPage = pages[pages.length - 1] as unknown as { getTabBar?: () => CustomTabBar } | undefined
    const tabBar = currentPage?.getTabBar?.()
    if (tabBar && shortcut) {
      tabBar.onResume = () => {
        if (active.value && !overlays.value && !globallyHidden.value)
          void shortcut.resume()
      }
    }
    tabBar?.update({
      selected: selectedIndex,
      theme: preferences.resolvedTheme.value,
      hidden: globallyHidden.value || overlays.value > 0,
      ...(shortcut ? { resumeAvailable: shortcut.available.value, resumePending: shortcut.pending.value, resumeBusy: shortcut.busy.value, resumeLabel: shortcut.label.value, resumeOpen: shortcut.open?.value ?? false, resumeCount: shortcut.count?.value ?? 0 } : {}),
    })
  }

  function activate() {
    active.value = true
    sync()
  }

  onShow(activate)
  onMounted(activate)
  onHide(() => {
    active.value = false
  })
  onUnmounted(() => {
    active.value = false
  })
  watch([overlays, preferences.resolvedTheme, globallyHidden], sync, { flush: 'post' })
  if (shortcut)
    watch([shortcut.available, shortcut.pending, shortcut.busy, shortcut.label, () => shortcut.open?.value, () => shortcut.count?.value], sync, { flush: 'post' })
  // #endif
}

/** Nested modal surfaces keep the native bar hidden until the last one closes. */
export function useNativeTabBarOverlay(isOpen: () => boolean) {
  const overlays = inject(overlayCountKey, null)
  if (!overlays)
    return

  let registered = false
  watch(isOpen, (open) => {
    if (open === registered)
      return
    registered = open
    overlays.value += open ? 1 : -1
  }, { immediate: true, flush: 'sync' })
  onUnmounted(() => {
    if (registered)
      overlays.value -= 1
  })
}
