import type { TodayProgressValue } from '../src/composables/useTodayProgressGrowth'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'

const hooks = vi.hoisted(() => ({ show: [] as (() => void)[], hide: [] as (() => void)[] }))
vi.mock('@dcloudio/uni-app', () => ({
  onShow: (hook: () => void) => hooks.show.push(hook),
  onHide: (hook: () => void) => hooks.hide.push(hook),
}))

const scopes: { stop: () => void }[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.resetModules()
})
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
})

async function open(first: TodayProgressValue | null) {
  hooks.show.length = 0
  hooks.hide.length = 0
  const { useTodayProgressGrowth } = await import('../src/composables/useTodayProgressGrowth')
  const source = shallowRef(first)
  const scope = effectScope()
  scopes.push(scope)
  const growth = scope.run(() => useTodayProgressGrowth(() => source.value, { motionAllowed: true }))!
  return { growth, source, show: () => hooks.show.forEach(hook => hook()), hide: () => hooks.hide.forEach(hook => hook()) }
}
const four: TodayProgressValue = { key: 'a:1', segments: 4, metric: '答题进度', value: 4 }

it('starts empty, then waits for the return before growing only the new part', async () => {
  const { growth, source, show, hide } = await open(four)
  expect([growth.lit.value, growth.displayed.value]).toEqual([0, 0])
  show()
  expect([growth.grownFrom.value, growth.lit.value]).toEqual([0, 4])
  vi.advanceTimersByTime(1000)
  expect(growth.displayed.value).toBe(4)

  hide()
  source.value = { ...four, segments: 7, value: 6 }
  await nextTick()
  expect([growth.lit.value, growth.displayed.value]).toEqual([4, 4])
  show()
  expect([growth.grownFrom.value, growth.lit.value, growth.displayed.value]).toEqual([4, 7, 4])
  vi.advanceTimersByTime(1000)
  expect(growth.displayed.value).toBe(6)
})

it('continues on a recreated page and restarts for another day or account', async () => {
  const first = await open(four)
  first.show()
  const second = await open({ ...four, segments: 6, value: 5 })
  expect([second.growth.lit.value, second.growth.displayed.value]).toEqual([4, 4])
  second.show()
  expect([second.growth.grownFrom.value, second.growth.lit.value]).toEqual([4, 6])

  second.source.value = { ...four, key: 'a:2', segments: 1, value: 1 }
  await nextTick()
  expect([second.growth.grownFrom.value, second.growth.lit.value, second.growth.displayed.value]).toEqual([0, 1, 0])
})

it('replaces the number when the metric changes and shrinks without growing', async () => {
  const { growth, source, show } = await open(four)
  show()
  vi.advanceTimersByTime(1000)
  source.value = { key: 'a:1', segments: 3, metric: '练习时间', value: 12 }
  await nextTick()
  expect([growth.grownFrom.value, growth.lit.value, growth.displayed.value]).toEqual([3, 3, 12])
  source.value = { key: 'a:1', segments: 11, metric: '今日目标', value: null }
  await nextTick()
  expect(growth.displayed.value).toBeNull()
})
