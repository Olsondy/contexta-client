import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFontReadiness } from '@/services/font-readiness'

afterEach(() => vi.useRealTimers())

describe('font readiness', () => {
  it('notifies waiting listeners once when fonts settle', () => {
    vi.useFakeTimers()
    const readiness = createFontReadiness()
    const listener = vi.fn()
    readiness.whenSettled(listener, 3000)
    readiness.markSettled()
    readiness.markSettled()
    vi.runAllTimers()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(readiness.isSettled()).toBe(true)
  })

  it('gives up waiting after the timeout and ignores a later settle', () => {
    vi.useFakeTimers()
    const readiness = createFontReadiness()
    const listener = vi.fn()
    readiness.whenSettled(listener, 3000)
    vi.advanceTimersByTime(2999)
    expect(listener).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    readiness.markSettled()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('does not call a cancelled listener', () => {
    vi.useFakeTimers()
    const readiness = createFontReadiness()
    const listener = vi.fn()
    readiness.whenSettled(listener, 3000)()
    readiness.markSettled()
    vi.runAllTimers()
    expect(listener).not.toHaveBeenCalled()
  })
})
