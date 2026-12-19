import type { InjectionKey, Ref } from 'vue'
import type { BadgeDefinition } from '@/domain/growth-badges'
import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, effectScope, inject, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue'
import { useLearningData } from '@/data/learning'
import { createBadgeCelebrations } from '@/domain/badge-celebrations'
import { useAccountStore } from '@/stores/account'

const overlayKey: InjectionKey<Ref<number>> = Symbol('badge-celebration-overlays')
let singleton: ReturnType<typeof createRuntime> | undefined

function createRuntime() {
  const account = useAccountStore()
  const queue = createBadgeCelebrations()
  const learning = useLearningData()
  const catalog = shallowRef<readonly BadgeDefinition[]>([])
  const state = shallowRef(queue.getSnapshot())
  queue.subscribe(value => state.value = value)
  let accountGeneration = 0
  // App lifetime, rather than the lifetime of whichever page first requested the queue.
  effectScope(true).run(() => watch(
    () => account.isAuthenticated.value ? account.currentAccount.value?.id ?? null : null,
    (owner) => {
      accountGeneration++
      catalog.value = []
      queue.setAccount(owner)
    },
    { immediate: true, flush: 'sync' },
  ))
  let currentHost: symbol | null = null
  async function presentPending(delayMs = 0): Promise<boolean> {
    const version = accountGeneration
    const owner = queue.getSnapshot().accountId
    if (!owner)
      return false
    if (delayMs > 0)
      await new Promise(resolve => setTimeout(resolve, delayMs))
    if (version !== accountGeneration || queue.getSnapshot().accountId !== owner)
      return false
    if (queue.getSnapshot().badges.length) {
      try {
        // A prior in-flight read can predate the award. The facade ensures this read follows it.
        const snapshot = await learning.refreshGrowth()
        if (version !== accountGeneration || queue.getSnapshot().accountId !== owner)
          return false
        catalog.value = snapshot.growth?.badgeCatalog ?? []
      }
      catch {
        if (version !== accountGeneration || queue.getSnapshot().accountId !== owner)
          return false
        // Keep confirmed cached metadata if a later refresh failed. Unknown awards stay silent.
        catalog.value = learning.getSnapshot().growth?.badgeCatalog ?? []
      }
    }
    return queue.presentPending(owner, catalog.value)
  }
  return {
    state,
    items: computed(() => catalog.value.filter(badge => state.value.badges.includes(badge.id))),
    receiveEvent: queue.receiveEvent,
    getAccountId: () => queue.getSnapshot().accountId,
    hasPending: () => queue.getSnapshot().badges.length > 0,
    presentPending,
    /**
     * Queues medals a non-learning command granted to `owner` and asks the foreground host to present
     * them. A page that navigates away before the dialog opens hands it to the next shown host.
     */
    celebrateGrant(owner: string | null, badgesGranted: readonly string[]) {
      queue.receiveGrant(owner, badgesGranted)
      if (owner && owner === queue.getSnapshot().accountId && queue.getSnapshot().badges.length)
        void presentPending()
    },
    dismiss: queue.dismiss,
    setHost(host: symbol, active: boolean, allowed: boolean) {
      if (active) {
        currentHost = host
        queue.setPresentationAllowed(allowed)
      }
      else if (currentHost === host) {
        currentHost = null
        queue.setPresentationAllowed(false)
      }
    },
  }
}

export function useBadgeCelebrations() {
  singleton ??= createRuntime()
  return singleton
}

/** Each shell owns its overlays, including cached pages; only the foreground host may present. */
export function useBadgeCelebrationHost(blocked: () => boolean) {
  const runtime = useBadgeCelebrations()
  const token = Symbol('badge-celebration-host')
  const active = ref(false)
  const overlays = ref(0)
  provide(overlayKey, overlays)
  onMounted(() => active.value = true)
  onShow(() => active.value = true)
  onHide(() => active.value = false)
  onUnmounted(() => runtime.setHost(token, false, false))
  watch(() => [active.value, overlays.value, blocked(), runtime.state.value.accountId] as const, () => {
    runtime.setHost(token, active.value, !blocked() && overlays.value === 0)
  }, { immediate: true, flush: 'sync' })
  return {
    state: runtime.state,
    items: runtime.items,
    open: computed(() => active.value && !blocked() && overlays.value === 0 && runtime.state.value.open),
    dismiss: runtime.dismiss,
  }
}

/** Existing dialog/sheet shells report their rendered exit too, preventing overlapping layers. */
export function useBadgeCelebrationBlocker(rendered: () => boolean) {
  const overlays = inject(overlayKey, null)
  if (!overlays)
    return
  let registered = false
  watch(rendered, (open) => {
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
