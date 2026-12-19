/**
 * Whether the runtime fonts requested at launch have settled (loaded or failed). The brand intro
 * holds its lockup until then, so a first launch does not show text switching weights (issue #67).
 */
export function createFontReadiness() {
  let settled = false
  const listeners = new Set<() => void>()

  return {
    isSettled: () => settled,
    markSettled() {
      if (settled)
        return
      settled = true
      const ready = [...listeners]
      listeners.clear()
      ready.forEach(listener => listener())
    },
    /** Calls `listener` once fonts settle or after `timeoutMs`; returns a cancel function. */
    whenSettled(listener: () => void, timeoutMs: number): () => void {
      if (settled) {
        listener()
        return () => {}
      }
      let done = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = () => {
        if (done)
          return
        done = true
        clearTimeout(timer)
        listeners.delete(finish)
        listener()
      }
      timer = setTimeout(finish, timeoutMs)
      listeners.add(finish)
      return () => {
        done = true
        clearTimeout(timer)
        listeners.delete(finish)
      }
    },
  }
}

export const fontReadiness = createFontReadiness()
