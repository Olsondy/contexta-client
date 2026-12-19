import type { CardReadingLike, CardReadingRef, SetCardReadingLikeInput } from '@/domain/card-reading-like'
import { computed, ref } from 'vue'
import { CardReadingLikeUnavailableError } from '@/domain/card-reading-like'

/** idle: no card; loading: count unknown, not tappable; failed: count unknown, tappable. */
export type CardReadingLikeStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'unavailable'

export interface UseCardReadingLikeOptions {
  load: (reading: CardReadingRef) => Promise<CardReadingLike>
  save: (input: SetCardReadingLikeInput) => Promise<CardReadingLike>
  createId?: () => string
  /** A save failed and the pill went back to the Server's state. */
  onSaveFailed?: () => void
}

function createLocalId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 3) | 8).toString(16)
  })
}

/**
 * Like state of the current word card's reading (Client ADR 0037). Taps show at once; while a
 * request is in flight further taps only change the wanted state, and one follow-up request is
 * sent if it still differs. Results for a previous card are dropped.
 */
export function useCardReadingLike(options: UseCardReadingLikeOptions) {
  const createId = options.createId ?? createLocalId
  const status = ref<CardReadingLikeStatus>('idle')
  const confirmed = ref<CardReadingLike | null>(null)
  const wanted = ref<boolean | null>(null)
  let reading: CardReadingRef | null = null
  let saving = false
  let card = 0

  const likedByMe = computed(() => wanted.value ?? confirmed.value?.likedByMe ?? false)
  const count = computed<number | null>(() => {
    const base = confirmed.value
    if (!base)
      return null
    if (wanted.value === null || wanted.value === base.likedByMe)
      return base.count
    return Math.max(0, base.count + (wanted.value ? 1 : -1))
  })
  const visible = computed(() => status.value !== 'idle' && status.value !== 'unavailable')
  const disabled = computed(() => status.value === 'loading')

  async function bind(next: CardReadingRef | null) {
    card += 1
    const current = card
    reading = next ? { ...next } : null
    confirmed.value = null
    wanted.value = null
    saving = false
    if (!next) {
      status.value = 'idle'
      return
    }
    status.value = 'loading'
    try {
      const like = await options.load(next)
      if (current !== card)
        return
      confirmed.value = { ...like }
      status.value = 'ready'
    }
    catch (error) {
      if (current === card)
        status.value = error instanceof CardReadingLikeUnavailableError ? 'unavailable' : 'failed'
    }
  }

  /** The reading to save for this card, while the wanted state still differs from the Server's. */
  function pendingSave(current: number): SetCardReadingLikeInput | null {
    if (current !== card || !reading || wanted.value === null || wanted.value === confirmed.value?.likedByMe)
      return null
    return { ...reading, liked: wanted.value, idempotencyKey: createId() }
  }

  async function flush(current: number) {
    saving = true
    try {
      for (let input = pendingSave(current); input; input = pendingSave(current)) {
        const like = await options.save(input)
        if (current !== card)
          return
        confirmed.value = { ...like }
        status.value = 'ready'
      }
      if (current === card)
        wanted.value = null
    }
    catch (error) {
      if (current !== card)
        return
      wanted.value = null
      if (error instanceof CardReadingLikeUnavailableError)
        status.value = 'unavailable'
      else
        options.onSaveFailed?.()
    }
    finally {
      if (current === card)
        saving = false
    }
  }

  function toggle() {
    if (!reading || (status.value !== 'ready' && status.value !== 'failed'))
      return
    wanted.value = !likedByMe.value
    if (!saving)
      void flush(card)
  }

  return { status, count, likedByMe, visible, disabled, bind, toggle }
}
