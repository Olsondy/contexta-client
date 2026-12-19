import { computed, ref, shallowRef, watch } from 'vue'

/** Independent requests retain confirmed values and reject late responses from a previous owner. */
export function useAccountResource<T>(owner: () => string | null, request: () => Promise<T>, initial?: { value: T }) {
  const value = shallowRef<T | null>(owner() && initial ? initial.value : null)
  const ready = ref(Boolean(owner() && initial))
  const loading = ref(false)
  const failed = ref(false)
  let generation = 0
  let pending: Promise<void> | undefined
  watch(owner, () => {
    generation++
    pending = undefined
    value.value = null
    ready.value = false
    loading.value = false
    failed.value = false
  }, { flush: 'sync' })

  function load() {
    if (pending)
      return pending
    if (!owner())
      return Promise.resolve()
    const version = generation
    const identity = owner()
    loading.value = true
    failed.value = false
    const task = (async () => {
      try {
        await Promise.resolve()
        if (version !== generation || identity !== owner())
          return
        const result = await request()
        if (version === generation && identity === owner()) {
          value.value = result
          ready.value = true
        }
      }
      catch {
        if (version === generation && identity === owner())
          failed.value = true
      }
      finally {
        if (version === generation) {
          loading.value = false
          pending = undefined
        }
      }
    })()
    pending = task
    return task
  }

  return { value, ready, loading, failed, waiting: computed(() => !ready.value && !failed.value), load }
}
