import { onUnmounted, ref } from 'vue'

/** Longest CountUp the design system allows for a key, settled number (DESIGN.md). */
const COUNT_UP_MS = 460
const FRAME_MS = 32

/**
 * A number that counts from where it last settled to a new value with an ease-out, using timers
 * rather than browser frames so both the mini program and H5 run it. Without motion it jumps.
 */
export function useCountUp(options: { motionAllowed: boolean }) {
  const displayed = ref<number | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  function stop() {
    if (timer)
      clearTimeout(timer)
    timer = undefined
  }

  /** Counts to `target`; `from` overrides the start, e.g. 0 on page entry. */
  function countTo(target: number | null, from = displayed.value) {
    stop()
    if (target === null || from === null || !options.motionAllowed || from === target) {
      displayed.value = target
      return
    }
    const startedAt = Date.now()
    const start = from
    function advance() {
      const progress = Math.min((Date.now() - startedAt) / COUNT_UP_MS, 1)
      displayed.value = Math.round(start + (target! - start) * (1 - (1 - progress) ** 3))
      if (progress < 1)
        timer = setTimeout(advance, FRAME_MS)
      else
        timer = undefined
    }
    advance()
  }

  onUnmounted(stop)
  return { displayed, countTo }
}
