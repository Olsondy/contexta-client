import type { ComputedRef, Ref } from 'vue'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, reactive, ref, watch } from 'vue'
import { buddyArtLayers } from '@/domain/buddy/manifest'
import { testWallPeekEntrance } from './helpers/buddy-bundle'

const script = readFileSync('src/components/ctxa/BuddyThumb.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

interface LayerImage {
  key: number
  url: string
  ready: boolean
}

interface ThumbApi {
  images: Ref<LayerImage[]>
  ready: ComputedRef<boolean>
  failed: Ref<boolean>
  loaded: (image: LayerImage) => void
  fail: (image: LayerImage) => void
  retry: () => void
}

function bundle(version = 'v1'): BuddyBundle {
  return {
    buddyId: 'alpha',
    form: 'base',
    version,
    canvas: 100,
    background: '#abcdef',
    naturalCorner: 'bottom-right',
    entrance: testWallPeekEntrance(),
    layers: [
      { role: 'body', url: `https://assets.example.com/${version}/body.svg`, z: 0, pivot: { x: 50, y: 100 } },
      { role: 'eye', side: 'left', url: `https://assets.example.com/${version}/eye.svg`, z: 1, pivot: { x: 50, y: 50 } },
    ],
  }
}

function setup(initial: BuddyBundle | null = bundle()) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const props = reactive<{ bundle: BuddyBundle | null, loading: boolean }>({ bundle: initial, loading: false })
  const emit = vi.fn()
  const api = scope.run(() => runInNewContext(`${compiled}\n({ images, ready, failed, loaded, fail, retry })`, {
    ref,
    computed,
    watch,
    buddyArtLayers,
    defineProps: () => props,
    defineEmits: () => emit,
  })) as ThumbApi
  return { api, props, emit }
}

describe('buddy thumbnail image readiness', () => {
  it('waits for every layer, including when a non-body layer finishes first', () => {
    const { api } = setup()
    expect(api.ready.value).toBe(false)
    api.loaded(api.images.value[1])
    expect(api.ready.value).toBe(false)
    api.loaded(api.images.value[0])
    expect(api.ready.value).toBe(true)
    expect(api.failed.value).toBe(false)
  })

  it('ignores load and error callbacks from a replaced bundle', () => {
    const { api, props } = setup()
    const old = [...api.images.value]
    props.bundle = bundle('v2')
    old.forEach(image => api.loaded(image))
    api.fail(old[0])
    expect(api.ready.value).toBe(false)
    expect(api.failed.value).toBe(false)
    api.images.value.forEach(image => api.loaded(image))
    expect(api.ready.value).toBe(true)
    api.fail(old[1])
    expect(api.failed.value).toBe(false)
  })

  it('retries the same URLs with fresh event identities and waits for all new layers', () => {
    const { api, emit } = setup()
    const old = [...api.images.value]
    api.loaded(old[0])
    api.fail(old[1])
    expect(api.failed.value).toBe(true)
    api.retry()
    expect(api.failed.value).toBe(false)
    expect(api.ready.value).toBe(false)
    expect(api.images.value.map(image => image.url)).toEqual(old.map(image => image.url))
    expect(api.images.value.every(image => old.every(previous => previous.key !== image.key))).toBe(true)
    old.forEach(image => api.loaded(image))
    api.fail(old[1])
    expect(api.ready.value).toBe(false)
    expect(api.failed.value).toBe(false)
    api.loaded(api.images.value[0])
    expect(api.ready.value).toBe(false)
    api.loaded(api.images.value[1])
    expect(api.ready.value).toBe(true)
    expect(emit).not.toHaveBeenCalled()
  })

  it('preserves ready images on an equivalent bundle refresh but reloads a changed layer URL', () => {
    const { api, props } = setup()
    api.images.value.forEach(image => api.loaded(image))
    const confirmed = api.images.value
    props.bundle = bundle()
    expect(api.images.value).toBe(confirmed)
    expect(api.ready.value).toBe(true)
    props.bundle = { ...bundle(), layers: bundle().layers.map(layer => ({ ...layer, url: `${layer.url}?revision=2` })) }
    expect(api.images.value).not.toBe(confirmed)
    expect(api.ready.value).toBe(false)
    api.fail(confirmed[0])
    expect(api.failed.value).toBe(false)
  })

  it('delegates a missing manifest retry and clears readiness when the bundle is removed', () => {
    const { api, props, emit } = setup()
    api.images.value.forEach(image => api.loaded(image))
    expect(api.ready.value).toBe(true)
    props.bundle = null
    expect(api.ready.value).toBe(false)
    expect(api.images.value).toEqual([])
    api.retry()
    expect(emit).toHaveBeenCalledExactlyOnceWith('retry')
    expect(api.images.value).toEqual([])
  })
})
