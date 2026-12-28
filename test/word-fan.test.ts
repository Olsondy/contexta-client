import type { WordFanCard } from '../src/components/ctxa/WordFan.vue'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'

const script = readFileSync('src/components/ctxa/WordFan.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import .*$/gm, '')
  .replace(/^export interface/gm, 'interface')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup.splice(0).forEach(fn => fn())
  vi.useRealTimers()
})

function cards(...words: string[]): WordFanCard[] {
  return words.map(word => ({ key: word, word, saved: false, priority: null }))
}

function setup(initial: { cards?: WordFanCard[], groupKey?: string, reducedMotion?: boolean } = {}) {
  const props = reactive({ cards: [] as WordFanCard[], width: 375, height: 362, groupKey: '', direction: 1, openedIndex: null, compactScale: null, ...initial })
  const emit = vi.fn()
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const api = scope.run(() => runInNewContext(`${compiled}\n({ shown, busy, waiting, cardKey, cardStyle, onCardTap, onSwipe })`, {
    computed,
    ref,
    watch,
    setTimeout,
    clearTimeout,
    getCurrentInstance: () => null,
    onUnmounted: () => {},
    defineOptions: () => {},
    defineExpose: () => {},
    defineProps: () => props,
    defineEmits: () => emit,
  }))!
  const keys = () => api.shown.value.map((card: WordFanCard, index: number) => api.cardKey(card, index))
  const transforms = () => api.shown.value.map((_: WordFanCard, index: number) => api.cardStyle(index).transform)
  return { api, props, emit, keys, transforms }
}

describe('word fan while the words load', () => {
  it('prints a full group on the same four cards without moving them', async () => {
    const { api, props, emit, keys, transforms } = setup()
    const waitingKeys = keys()
    const places = transforms()
    expect(waitingKeys).toHaveLength(4)
    api.onCardTap(1)
    api.onSwipe({ direction: 1 })
    expect(emit).not.toHaveBeenCalled()
    props.cards = cards('a', 'b', 'c', 'd')
    props.groupKey = 'book:0:120'
    await nextTick()
    expect(api.shown.value.map((card: WordFanCard) => card.word)).toEqual(['a', 'b', 'c', 'd'])
    expect(keys()).toEqual(waitingKeys)
    expect(transforms()).toEqual(places)
    api.onCardTap(1)
    expect(emit).toHaveBeenCalledWith('open', 1)
  })

  it.each([1, 2, 3])('lets the spare cards fade when the group has %i', async (count) => {
    const { api, props, keys, transforms } = setup()
    props.cards = cards('a', 'b', 'c').slice(0, count)
    props.groupKey = 'book:0:3'
    await nextTick()
    const opacity = api.shown.value.map((_: WordFanCard, index: number) => api.cardStyle(index).opacity)
    expect(opacity).toEqual([0, 1, count > 1 ? 1 : 0, count > 2 ? 1 : 0])
    const settling = { keys: keys().slice(1, 1 + count), transforms: transforms().slice(1, 1 + count) }
    vi.runAllTimers()
    await nextTick()
    expect(api.busy.value).toBe(false)
    expect(api.shown.value).toHaveLength(count)
    // Dropping the faded cards leaves the remaining ones exactly where they settled.
    expect(keys()).toEqual(settling.keys)
    expect(transforms()).toEqual(settling.transforms)
  })

  it('deals the next group with its own cards and returns to blank cards when the words go', async () => {
    const { props, keys } = setup({ cards: cards('a', 'b', 'c', 'd'), groupKey: 'book:0:8' })
    expect(keys()).toEqual(['a', 'b', 'c', 'd'])
    props.cards = cards('e', 'f', 'g', 'h')
    props.groupKey = 'book:4:8'
    await nextTick()
    vi.runAllTimers()
    expect(keys()).toEqual(['e', 'f', 'g', 'h'])
    props.cards = []
    props.groupKey = ''
    await nextTick()
    expect(keys()).toEqual(['blank-0', 'blank-1', 'blank-2', 'blank-3'])
  })

  it('accepts the next swipe while the new cards are still springing open', async () => {
    const { api, props, emit, keys } = setup({ cards: cards('a', 'b', 'c', 'd'), groupKey: 'book:0:12' })
    props.cards = cards('e', 'f', 'g', 'h')
    props.groupKey = 'book:4:12'
    await nextTick()
    vi.advanceTimersByTime(300)
    api.onSwipe({ direction: 1 })
    expect(emit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(330)
    api.onSwipe({ direction: 1 })
    expect(emit).toHaveBeenCalledExactlyOnceWith('swipe', 1)
    props.cards = cards('i', 'j', 'k', 'l')
    props.groupKey = 'book:8:12'
    await nextTick()
    // The interrupted spring must not strip the transitions of the new deal.
    vi.advanceTimersByTime(500)
    expect(api.busy.value).toBe(true)
    expect(api.cardStyle(0).transition).toContain('transform')
    vi.runAllTimers()
    expect(keys()).toEqual(['i', 'j', 'k', 'l'])
    expect(api.busy.value).toBe(false)
  })
})
