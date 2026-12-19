import { getCurrentInstance, nextTick, ref } from 'vue'

interface ScrollEvent {
  detail?: { scrollTop?: number, scrollHeight?: number }
}

interface MeasuredRect {
  height?: number
  scrollTop?: number
}

/** Fractional scroll positions can stop just short of the end. */
const END_TOLERANCE = 2

/**
 * Whether a vertical scroll-view shows its first and last line (Client ADR 0037). The viewport and
 * content are measured with a selector query, which works in WeChat and H5, then scroll events keep
 * the state current. Content shorter than the viewport counts as at both ends.
 */
export function useScrollEnd(
  selectors: { viewport: string, content: string },
  /** State before the first measurement, so a fade that is usually shown does not pop in afterwards. */
  initial: { atStart?: boolean, atEnd?: boolean } = {},
) {
  const instance = getCurrentInstance()
  const atStart = ref(initial.atStart ?? true)
  const atEnd = ref(initial.atEnd ?? true)
  let viewportHeight = 0
  let measurement = 0

  async function measure() {
    const current = ++measurement
    await nextTick()
    uni.createSelectorQuery()
      .in(instance?.proxy)
      .select(selectors.viewport)
      .fields({ size: true, scrollOffset: true }, () => {})
      .select(selectors.content)
      .fields({ size: true }, () => {})
      .exec((results) => {
        if (current !== measurement)
          return
        const [viewport, content] = (results ?? []) as Array<MeasuredRect | null>
        viewportHeight = viewport?.height ?? 0
        atStart.value = (viewport?.scrollTop ?? 0) <= END_TOLERANCE
        atEnd.value = !viewportHeight || !content?.height || content.height <= viewportHeight + END_TOLERANCE
      })
  }

  function onScroll(event: ScrollEvent) {
    const { scrollTop, scrollHeight } = event.detail ?? {}
    if (typeof scrollTop === 'number')
      atStart.value = scrollTop <= END_TOLERANCE
    if (viewportHeight && typeof scrollTop === 'number' && typeof scrollHeight === 'number')
      atEnd.value = scrollTop + viewportHeight >= scrollHeight - END_TOLERANCE
  }

  return { atStart, atEnd, measure, onScroll }
}
