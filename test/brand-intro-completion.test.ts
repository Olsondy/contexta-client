import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBrandIntroCompletion } from '@/services/brand-intro-completion'

afterEach(() => vi.useRealTimers())

describe('brand intro completion', () => {
  it('waits for the curtain, ignores child animations, and finishes once', () => {
    vi.useFakeTimers()
    const finish = vi.fn()
    const intro = createBrandIntroCompletion(finish)
    intro.start(2600)
    intro.animationEnd('child')
    vi.advanceTimersByTime(2600)
    expect(finish).not.toHaveBeenCalled()
    intro.animationEnd('ctxa-brand-curtain')
    vi.runAllTimers()
    expect(finish).toHaveBeenCalledTimes(1)
  })

  it('does not run the fallback in the background and completes on return', () => {
    vi.useFakeTimers()
    const finish = vi.fn()
    const intro = createBrandIntroCompletion(finish)
    intro.start(2600)
    intro.hide()
    vi.advanceTimersByTime(10000)
    expect(finish).not.toHaveBeenCalled()
    intro.animationEnd('ctxa-brand-curtain')
    expect(finish).not.toHaveBeenCalled()
    intro.show()
    expect(finish).toHaveBeenCalledTimes(1)
  })

  it('recovers if the animation event never arrives', () => {
    vi.useFakeTimers()
    const finish = vi.fn()
    const intro = createBrandIntroCompletion(finish)
    intro.start(2600)
    vi.advanceTimersByTime(4100)
    expect(finish).toHaveBeenCalledTimes(1)
  })

  it('runs no fallback while held for fonts and resumes with the time left', () => {
    vi.useFakeTimers()
    const finish = vi.fn()
    const intro = createBrandIntroCompletion(finish)
    intro.start(2600)
    vi.advanceTimersByTime(1200)
    intro.hold()
    intro.hide()
    intro.show()
    vi.advanceTimersByTime(10000)
    expect(finish).not.toHaveBeenCalled()
    intro.resume(1400)
    vi.advanceTimersByTime(1400 + 1499)
    expect(finish).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(finish).toHaveBeenCalledTimes(1)
  })
})
