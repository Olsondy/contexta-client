let pending = false

// #ifdef MP-WEIXIN
pending = true
// #endif

const callbacks = new Set<() => void>()

export function isBrandIntroPending() {
  return pending
}

export function afterBrandIntro(callback: () => void) {
  if (!pending) {
    callback()
    return
  }
  callbacks.add(callback)
}

export function finishBrandIntro() {
  if (!pending)
    return
  pending = false
  const ready = [...callbacks]
  callbacks.clear()
  ready.forEach(callback => callback())
}
