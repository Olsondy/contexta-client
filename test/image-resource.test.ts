import { afterEach, describe, expect, it } from 'vitest'
import { effectScope, ref } from 'vue'
import { useImageResource } from '@/composables/useImageResource'

const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

function setup() {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const src = ref<string | null>('avatar-a')
  const fallback = ref<string | null>('brand-light')
  const image = scope.run(() => useImageResource(() => src.value, () => fallback.value))!
  return { src, fallback, image }
}

describe('native image readiness', () => {
  it('retries the same URL under a new identity and rejects events from the failed attempt', () => {
    const { image } = setup()
    const previous = image.images.value[0]
    image.retry()
    const next = image.images.value[0]
    expect(next.src).toBe(previous.src)
    expect(next.key).not.toBe(previous.key)
    image.failed(previous)
    image.loaded(previous)
    expect(image.ready.value).toBe(false)
    image.loaded(next)
    expect(image.ready.value).toBe(true)
  })
  it('reveals only after load, and preserves a ready image on unrelated theme changes', () => {
    const { image, fallback } = setup()
    expect(image.loading.value).toBe(true)
    expect(image.ready.value).toBe(false)
    image.loaded(image.images.value[0])
    const key = image.current.value?.key
    fallback.value = 'brand-dark'
    expect(image.ready.value).toBe(true)
    expect(image.current.value?.key).toBe(key)
  })

  it('rejects stale native events even when the URL returns to the same value', () => {
    const { src, image } = setup()
    const previous = image.images.value[0]
    src.value = 'avatar-b'
    src.value = 'avatar-a'
    image.loaded(previous)
    image.failed(previous)
    expect(image.loading.value).toBe(true)
    expect(image.current.value?.src).toBe('avatar-a')
    image.loaded(image.images.value[0])
    expect(image.ready.value).toBe(true)
  })

  it('waits for a fallback, stops after its failure, and ignores duplicate errors', () => {
    const { image, fallback } = setup()
    const primary = image.images.value[0]
    image.failed(primary)
    const alternate = image.images.value[0]
    expect(alternate.src).toBe('brand-light')
    image.failed(primary)
    expect(image.current.value?.key).toBe(alternate.key)
    image.failed(alternate)
    expect(image.loading.value).toBe(false)
    expect(image.images.value).toEqual([])
    image.failed(alternate)
    expect(image.images.value).toEqual([])
    fallback.value = 'brand-dark'
    image.loaded(image.images.value[0])
    expect(image.ready.value).toBe(true)
  })

  it('clears the previous account image without loading a fallback when the source is absent', () => {
    const { image, src } = setup()
    const old = image.images.value[0]
    src.value = null
    image.loaded(old)
    expect(image.current.value).toBeNull()
    expect(image.images.value).toEqual([])
  })
})
