import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useCountUp } from '@/composables/useCountUp'

function create(motionAllowed: boolean) {
  const scope = effectScope()
  const counter = scope.run(() => useCountUp({ motionAllowed }))!
  return { ...counter, scope }
}

describe('count up', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('counts from the start to the target within 460ms, ending exactly on it', () => {
    const { displayed, countTo } = create(true)
    countTo(57, 0)
    expect(displayed.value).toBe(0)

    vi.advanceTimersByTime(224)
    expect(displayed.value).toBeGreaterThan(0)
    expect(displayed.value).toBeLessThan(57)

    vi.advanceTimersByTime(260)
    expect(displayed.value).toBe(57)
  })

  it('counts down from the last settled value after spending', () => {
    const { displayed, countTo } = create(true)
    countTo(57, 57)
    countTo(17)
    vi.advanceTimersByTime(500)
    expect(displayed.value).toBe(17)
  })

  it('jumps straight to the value without motion or without a known start', () => {
    const still = create(false)
    still.countTo(57, 0)
    expect(still.displayed.value).toBe(57)

    const unknown = create(true)
    unknown.countTo(57)
    expect(unknown.displayed.value).toBe(57)
    unknown.countTo(null)
    expect(unknown.displayed.value).toBeNull()
  })
})
