import { onHide, onShow } from '@dcloudio/uni-app'
import { onUnmounted, ref, watch } from 'vue'
import { useCountUp } from '@/composables/useCountUp'

export interface TodayProgressValue {
  /** Account and business day; another key starts again from an empty arc. */
  key: string
  segments: number
  /** What the central number counts; a different metric replaces the number instead of counting. */
  metric: string
  /** Null when the centre shows words instead of a number. */
  value: number | null
}

/** Lets the page entrance become visible before the arc grows. */
export const TODAY_GROWTH_DELAY_MS = 200

// What the learner last saw. Kept for this app launch, so a recreated page also continues from it.
let shown: TodayProgressValue | null = null

/**
 * The arc and its number continue from what the learner last saw, and only while the page is visible:
 * progress confirmed during practice waits for the return instead of growing unseen.
 */
export function useTodayProgressGrowth(source: () => TodayProgressValue | null, options: { motionAllowed: boolean }) {
  const lit = ref(0)
  /** First segment that is new since the last look; those from here to `lit` animate. */
  const grownFrom = ref(0)
  const { displayed, countTo } = useCountUp(options)
  let visible = false
  let currentKey: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function clearTimer() {
    if (timer)
      clearTimeout(timer)
    timer = undefined
  }

  function apply() {
    const next = source()
    if (!next) {
      clearTimer()
      currentKey = null
      lit.value = 0
      grownFrom.value = 0
      countTo(null)
      return
    }
    const before = shown?.key === next.key ? shown : null
    const sameMetric = !before || before.metric === next.metric
    if (currentKey !== next.key) {
      clearTimer()
      currentKey = next.key
      lit.value = before?.segments ?? 0
      grownFrom.value = lit.value
      const start = next.value === null ? null : before && sameMetric ? before.value : before ? next.value : 0
      countTo(start, start)
    }
    if (!visible || (before && sameMetric && before.segments === next.segments && before.value === next.value))
      return
    if (before?.segments !== next.segments) {
      grownFrom.value = Math.min(before?.segments ?? 0, next.segments)
      lit.value = next.segments
    }
    clearTimer()
    if (sameMetric && next.value !== null && displayed.value !== null)
      timer = setTimeout(() => countTo(next.value), options.motionAllowed ? TODAY_GROWTH_DELAY_MS : 0)
    else
      countTo(next.value, next.value)
    shown = { ...next }
  }

  watch(source, apply, { immediate: true })
  onShow(() => {
    visible = true
    apply()
  })
  onHide(() => {
    visible = false
    // Growth already seen must not replay when a host restarts animations on the next show.
    grownFrom.value = lit.value
  })
  onUnmounted(clearTimer)

  return { lit, grownFrom, displayed }
}
