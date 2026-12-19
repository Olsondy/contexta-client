export const BRAND_INTRO_FONT_WAIT_MS = 3000
export const BRAND_INTRO_GATE_WAIT_MS = 5000

export interface BrandIntroHoldOptions {
  /** Waits for runtime fonts; calls `listener` once settled or after `timeoutMs`; returns a cancel. */
  whenFontsSettled: (listener: () => void, timeoutMs: number) => () => void
  fontsSettled: () => boolean
  /** The startup gate is still reading (session, agreement, first-run decision). */
  gateWaiting: () => boolean
  /**
   * The learner must answer something shown over the resting lockup (the User Agreement consent).
   * Unlike the startup reads this has no cap: the intro stays until the answer.
   */
  parked?: () => boolean
  onHold: () => void
  onRelease: () => void
}

/**
 * Keeps the cold-start brand intro on its resting frame until fonts settle and the startup gate has
 * finished reading, so the intro itself is the loading state. Each reason is capped; after the cap
 * the intro leaves and the page shell's own loading gate takes over.
 */
export function createBrandIntroHold(options: BrandIntroHoldOptions) {
  let held = false
  let finished = false
  let fontsPending = false
  let gateCapped = false
  let cancelFontWait: (() => void) | undefined
  let gateTimer: ReturnType<typeof setTimeout> | undefined

  function waiting() {
    return fontsPending || Boolean(options.parked?.()) || (!gateCapped && options.gateWaiting())
  }

  function dispose() {
    cancelFontWait?.()
    cancelFontWait = undefined
    if (gateTimer !== undefined)
      clearTimeout(gateTimer)
    gateTimer = undefined
  }

  function update() {
    if (!held || finished || waiting())
      return
    finished = true
    held = false
    dispose()
    options.onRelease()
  }

  return {
    /** The animation reached its resting frame: hold there if anything is still loading. */
    reachHoldPoint() {
      if (held || finished)
        return
      fontsPending = !options.fontsSettled()
      if (!waiting()) {
        finished = true
        return
      }
      held = true
      options.onHold()
      if (fontsPending) {
        cancelFontWait = options.whenFontsSettled(() => {
          cancelFontWait = undefined
          fontsPending = false
          update()
        }, BRAND_INTRO_FONT_WAIT_MS)
      }
      gateTimer = setTimeout(() => {
        gateTimer = undefined
        gateCapped = true
        update()
      }, BRAND_INTRO_GATE_WAIT_MS)
    },
    /** Call whenever the gate's waiting state changes. */
    update,
    dispose,
  }
}
