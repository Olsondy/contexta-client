export function useAppHeaderScroll(threshold = 4) {
  const headerScrolled = ref(false)

  function updateHeaderScroll(scrollTop: number) {
    headerScrolled.value = scrollTop > threshold
  }

  return {
    headerScrolled,
    updateHeaderScroll,
  }
}
