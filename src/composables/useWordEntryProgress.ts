import type { WordCardProgress } from '@/data/learning/models'
import type { LearningWordTrack } from '@/domain/learning-content'
import { ref, watch } from 'vue'

type EntryTrack = Pick<LearningWordTrack, 'word' | 'wordbookId' | 'releaseId' | 'releaseItemId' | 'availability'>

export interface UseWordEntryProgressOptions {
  accountId: () => string | undefined
  track: () => EntryTrack | null
  /** The words beside an opened card; empty while no card is open. */
  neighbours: () => readonly (EntryTrack | null)[]
  /** The page is on screen; late results must not act on a hidden page. */
  visible: () => boolean
  /** The words are confirmed for a signed-in learner. */
  ready: () => boolean
  prepare: () => Promise<unknown>
  load: (key: { wordbookId: string, word: string }) => Promise<WordCardProgress | null>
}

/**
 * What the practice action of the current word offers. Progress already read while the page is on
 * screen is kept per account and word content: coming back to a word shows its action at once and
 * refreshes quietly. The page forgets it on hide, because practice changes it.
 */
export function useWordEntryProgress(options: UseWordEntryProgressOptions) {
  const progress = ref<WordCardProgress | null>(null)
  const loading = ref(false)
  const cache = new Map<string, WordCardProgress>()
  const prefetching = new Set<string>()
  let request = 0
  let shownKey = ''

  function keyOf(accountId: string | undefined, track: EntryTrack | null) {
    return JSON.stringify([accountId, track?.wordbookId, track?.releaseId, track?.releaseItemId, track?.word, track?.availability])
  }

  watch(
    [() => options.visible() && options.ready(), () => keyOf(options.accountId(), options.track())],
    async ([ready, key]) => {
      const version = ++request
      // onHide runs before the outgoing page finishes its navigation animation. Invalidate pending
      // reads, but keep the last rendered state unless the account or displayed content has changed.
      if (!options.visible() && key === shownKey)
        return
      // Refresh the same card in place; only a different owner/content loses its confirmed label.
      if (key !== shownKey)
        progress.value = cache.get(key) ?? null
      shownKey = key
      loading.value = false
      const track = options.track()
      if (!ready || !options.accountId() || !track || track.availability === 'revoked')
        return
      // A known action stays usable while it refreshes; only an unknown one waits.
      loading.value = !cache.has(key)
      try {
        // Existing cards can fetch progress alongside the wordbook refresh, after account binding.
        await options.prepare()
        if (version !== request)
          return
        const result = await options.load({ wordbookId: track.wordbookId, word: track.word })
        // An unknown result (null) is never remembered as a confirmed action.
        if (options.visible() && result)
          cache.set(key, result)
        if (version === request)
          progress.value = result
      }
      catch {
        // Unknown progress must not be presented as a confirmed new word.
        if (version === request)
          progress.value = null
      }
      finally {
        if (version === request)
          loading.value = false
      }
    },
    { immediate: true },
  )

  // The cards beside an opened word read their progress ahead, so a swipe lands on a ready action.
  watch(() => options.neighbours(), (tracks) => {
    const accountId = options.accountId()
    if (!accountId || !options.visible() || !options.ready())
      return
    for (const track of tracks) {
      if (!track || track.availability === 'revoked')
        continue
      const key = keyOf(accountId, track)
      if (cache.has(key) || prefetching.has(key))
        continue
      prefetching.add(key)
      options.load({ wordbookId: track.wordbookId, word: track.word })
        .then((result) => {
          if (result && options.visible() && options.accountId() === accountId)
            cache.set(key, result)
        })
        .catch(() => {})
        .finally(() => prefetching.delete(key))
    }
  })

  return {
    progress,
    loading,
    forget: () => cache.clear(),
    /** The page is gone: no pending read may write any more. */
    cancel: () => request++,
  }
}
