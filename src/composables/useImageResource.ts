import { computed, ref, watch } from 'vue'

interface ImageResource {
  key: number
  src: string
  status: 'loading' | 'ready' | 'failed'
}

/** Native image events belong to a particular source, including repeated URLs after a retry. */
export function useImageResource(source: () => string | null | undefined, fallback: () => string | null | undefined = () => null) {
  const current = ref<ImageResource | null>(null)
  let revision = 0

  function replace(src: string | null | undefined) {
    current.value = src ? { key: ++revision, src, status: 'loading' } : null
  }

  watch(source, replace, { immediate: true, flush: 'sync' })
  watch(fallback, () => {
    if (current.value?.src !== source())
      replace(fallback())
  }, { flush: 'sync' })

  function loaded(image: ImageResource) {
    if (current.value?.key === image.key && current.value.status === 'loading')
      current.value.status = 'ready'
  }

  function failed(image: ImageResource) {
    if (current.value?.key !== image.key || current.value.status !== 'loading')
      return
    const next = fallback()
    if (next && next !== image.src)
      replace(next)
    else
      current.value.status = 'failed'
  }

  return {
    current,
    // A keyed loop captures the source identity in each native event handler.
    images: computed(() => current.value && current.value.status !== 'failed' ? [current.value] : []),
    ready: computed(() => current.value?.status === 'ready'),
    loading: computed(() => current.value?.status === 'loading'),
    loaded,
    failed,
    retry: () => replace(source()),
  }
}
