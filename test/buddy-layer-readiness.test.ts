import type { BuddyBundle } from '@/domain/buddy/manifest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, reactive, ref, watch } from 'vue'
import { buddyArtLayers, buddyLayerSide } from '@/domain/buddy/manifest'
import { testWallPeekEntrance } from './helpers/buddy-bundle'

const script = readFileSync('src/components/ctxa/Buddy.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

function bundle(id: string): BuddyBundle {
  return {
    buddyId: id,
    form: 'base',
    version: '1',
    canvas: 100,
    background: '#ffffff',
    naturalCorner: 'bottom-left',
    entrance: testWallPeekEntrance(),
    layers: [
      { role: 'body', url: `${id}/body.svg`, z: 0, pivot: { x: 50, y: 50 } },
      { role: 'eye', side: 'left', url: `${id}/eyes.svg`, z: 1, pivot: { x: 50, y: 50 } },
    ],
  }
}

function setup(waitForLayers = true) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const props = reactive({ bundle: bundle('first'), waitForLayers, active: false })
  const emit = vi.fn()
  const api = scope.run(() => runInNewContext(`${compiled}\n({ onLayerLoad, onLayerError, failed })`, {
    ref,
    computed,
    watch,
    buddyArtLayers,
    buddyLayerSide,
    setTimeout,
    clearTimeout,
    defineProps: () => props,
    withDefaults: (value: unknown) => value,
    defineEmits: () => emit,
    defineExpose: () => {},
    onUnmounted: (stop: () => void) => cleanup.push(stop),
    createBuddyTapTracker: () => ({}),
  }))!
  return { api, props, emit }
}

describe('profile buddy layer readiness', () => {
  it('waits for every layer and reports readiness only once', () => {
    const { api, props, emit } = setup()
    api.onLayerLoad(props.bundle.layers[0])
    expect(emit).not.toHaveBeenCalled()
    api.onLayerLoad(props.bundle.layers[1])
    api.onLayerLoad(props.bundle.layers[0])
    expect(emit).toHaveBeenCalledExactlyOnceWith('ready')
  })

  it('keeps the existing body-ready behavior on other surfaces', () => {
    const { api, props, emit } = setup(false)
    api.onLayerLoad(props.bundle.layers[0])
    expect(emit).toHaveBeenCalledExactlyOnceWith('ready')
  })

  it('ignores a previous bundle and never reveals an incomplete failed illustration', () => {
    const { api, props, emit } = setup()
    const previous = props.bundle
    props.bundle = bundle('second')
    api.onLayerLoad(previous.layers[0])
    api.onLayerError(previous.layers[1])
    expect(api.failed.value).toBe(false)
    api.onLayerLoad(props.bundle.layers[0])
    api.onLayerError(props.bundle.layers[1])
    api.onLayerLoad(props.bundle.layers[1])
    expect(emit).toHaveBeenCalledExactlyOnceWith('failed')
  })
})
