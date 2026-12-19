const FALLBACK_GRACE_MS = 1500

/** Wait for the curtain animation, while keeping the fallback out of the background. */
export function createBrandIntroCompletion(onComplete: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let foreground = true
  let animationEnded = false
  let completed = false
  let started = false
  let held = false
  let remaining = 0

  function clearTimer() {
    if (timer !== undefined)
      clearTimeout(timer)
    timer = undefined
  }

  function complete() {
    if (completed)
      return
    completed = true
    clearTimer()
    onComplete()
  }

  function schedule() {
    clearTimer()
    if (foreground && started && !held && !completed)
      timer = setTimeout(complete, Math.max(0, remaining) + FALLBACK_GRACE_MS)
  }

  return {
    start(remainingMs: number) {
      started = true
      remaining = remainingMs
      schedule()
    },
    /** The intro holds its lockup (fonts still loading); no fallback runs while held. */
    hold() {
      held = true
      clearTimer()
    },
    /** Continues after a hold with the animation time that was still left. */
    resume(remainingMs: number) {
      if (!held)
        return
      held = false
      remaining = remainingMs
      schedule()
    },
    animationEnd(targetId: string | undefined) {
      if (targetId !== 'ctxa-brand-curtain' || completed)
        return
      animationEnded = true
      if (foreground)
        complete()
    },
    hide() {
      foreground = false
      clearTimer()
    },
    show() {
      foreground = true
      if (animationEnded)
        complete()
      else
        schedule()
    },
    dispose: clearTimer,
  }
}
