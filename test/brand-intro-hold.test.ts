import { afterEach, describe, expect, it, vi } from 'vitest'
import { BRAND_INTRO_FONT_WAIT_MS, BRAND_INTRO_GATE_WAIT_MS, createBrandIntroHold } from '@/services/brand-intro-hold'

afterEach(() => vi.useRealTimers())

function setup(state: { fonts: boolean, gate: boolean, parked?: boolean }) {
  let settleFonts: (() => void) | undefined
  const onHold = vi.fn()
  const onRelease = vi.fn()
  const hold = createBrandIntroHold({
    fontsSettled: () => state.fonts,
    whenFontsSettled: (listener, timeoutMs) => {
      settleFonts = listener
      const timer = setTimeout(listener, timeoutMs)
      return () => clearTimeout(timer)
    },
    gateWaiting: () => state.gate,
    parked: () => Boolean(state.parked),
    onHold,
    onRelease,
  })
  return { hold, onHold, onRelease, settleFonts: () => settleFonts?.() }
}

describe('brand intro hold', () => {
  it('plays straight through when nothing is loading', () => {
    vi.useFakeTimers()
    const { hold, onHold, onRelease } = setup({ fonts: true, gate: false })
    hold.reachHoldPoint()
    expect(onHold).not.toHaveBeenCalled()
    expect(onRelease).not.toHaveBeenCalled()
  })

  it('holds while the gate reads and leaves once it finishes', () => {
    vi.useFakeTimers()
    const state = { fonts: true, gate: true }
    const { hold, onHold, onRelease } = setup(state)
    hold.reachHoldPoint()
    expect(onHold).toHaveBeenCalledTimes(1)
    hold.update()
    expect(onRelease).not.toHaveBeenCalled()
    state.gate = false
    hold.update()
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('waits for both fonts and the gate', () => {
    vi.useFakeTimers()
    const state = { fonts: false, gate: true }
    const { hold, onRelease, settleFonts } = setup(state)
    hold.reachHoldPoint()
    settleFonts()
    expect(onRelease).not.toHaveBeenCalled()
    state.gate = false
    hold.update()
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('hands over to the loading page once the gate wait is capped', () => {
    vi.useFakeTimers()
    const { hold, onRelease } = setup({ fonts: true, gate: true })
    hold.reachHoldPoint()
    vi.advanceTimersByTime(BRAND_INTRO_GATE_WAIT_MS - 1)
    expect(onRelease).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('stops waiting for fonts after their cap', () => {
    vi.useFakeTimers()
    const { hold, onRelease } = setup({ fonts: false, gate: false })
    hold.reachHoldPoint()
    vi.advanceTimersByTime(BRAND_INTRO_FONT_WAIT_MS)
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('does not hold again after it has left', () => {
    vi.useFakeTimers()
    const state = { fonts: true, gate: true }
    const { hold, onHold, onRelease } = setup(state)
    hold.reachHoldPoint()
    state.gate = false
    hold.update()
    state.gate = true
    hold.update()
    hold.reachHoldPoint()
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('stays on the lockup past the gate cap until the consent is answered', () => {
    vi.useFakeTimers()
    const state = { fonts: true, gate: true, parked: false }
    const { hold, onRelease } = setup(state)
    hold.reachHoldPoint()
    state.gate = false
    state.parked = true
    hold.update()
    vi.advanceTimersByTime(BRAND_INTRO_GATE_WAIT_MS * 4)
    expect(onRelease).not.toHaveBeenCalled()
    state.parked = false
    hold.update()
    expect(onRelease).toHaveBeenCalledTimes(1)
  })

  it('holds at the resting frame when the consent is already waiting', () => {
    vi.useFakeTimers()
    const { hold, onHold } = setup({ fonts: true, gate: false, parked: true })
    hold.reachHoldPoint()
    expect(onHold).toHaveBeenCalledTimes(1)
  })
})
