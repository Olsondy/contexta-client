const PAGE_ENTRANCE_WINDOW_MS = 840

function allowsMotion() {
  let allowed = true

  // #ifdef H5
  if (typeof window !== 'undefined')
    allowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // #endif

  return allowed
}

export function usePageEntranceMotion() {
  const motionAllowed = allowsMotion()
  const pageEntering = ref(motionAllowed)
  let pageEntranceTimer: ReturnType<typeof setTimeout> | undefined

  onMounted(() => {
    if (!motionAllowed)
      return

    pageEntranceTimer = setTimeout(() => {
      pageEntering.value = false
    }, PAGE_ENTRANCE_WINDOW_MS)
  })

  onUnmounted(() => {
    if (pageEntranceTimer)
      clearTimeout(pageEntranceTimer)
  })

  return {
    motionAllowed,
    pageEntering,
  }
}
