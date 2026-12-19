import { readonly, ref } from 'vue'

export type ToastTone = 'plain' | 'success' | 'error'
export type ToastPosition = 'top' | 'center'

export interface ToastOptions {
  outlined?: boolean
  /** A quieter second line, in the neutral toast ink. */
  detail?: string | null
}

export interface ToastMessage {
  id: number
  text: string
  tone: ToastTone
  position: ToastPosition
  outlined: boolean
  detail: string | null
}

const DEFAULT_DURATION = 2200

const current = ref<ToastMessage | null>(null)
let nextId = 0
let timer: ReturnType<typeof setTimeout> | undefined

/** The message every mounted `CtxaToast` renders; one global slot, so it survives route changes. */
export const toastMessage = readonly(current)

/** Show a brief message. A newer message replaces the current one instead of queueing. */
export function showToast(text: string, tone: ToastTone = 'plain', duration = DEFAULT_DURATION, position: ToastPosition = 'top', options: ToastOptions = {}) {
  if (timer !== undefined)
    clearTimeout(timer)
  current.value = { id: ++nextId, text, tone, position, outlined: options.outlined ?? false, detail: options.detail ?? null }
  timer = setTimeout(dismissToast, duration)
}

export function dismissToast() {
  if (timer !== undefined)
    clearTimeout(timer)
  timer = undefined
  current.value = null
}
