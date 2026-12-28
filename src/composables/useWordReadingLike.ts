import type { LearningWordTrack } from '@/domain/learning-content'
import { computed, watch } from 'vue'
import { useCardReadingLike } from '@/composables/useCardReadingLike'
import { useLearningData } from '@/data/learning'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

type LikedTrack = Pick<LearningWordTrack, 'word' | 'releaseItemId' | 'availability'>

/**
 * The like shown on an opened word (Client ADR 0037): it belongs to the word on screen, and revoked
 * content cannot be liked. Each word's last known count and own like are remembered on this page, so
 * previews show them and the live card keeps them until its fresh read arrives.
 */
export function useWordReadingLike(currentTrack: () => LikedTrack | null) {
  const learning = useLearningData()
  const account = useAccountStore()
  const readingLike = useCardReadingLike({
    load: reading => learning.getCardReadingLike(reading),
    save: input => learning.setCardReadingLike(input),
    onSaveFailed: () => showToast('点赞未保存，请稍后重试', 'error'),
  })
  const cache = new Map<string, { count: number | null, liked: boolean }>()

  function keyOf(track: LikedTrack) {
    return `${account.currentAccount.value?.id ?? ''}\n${track.releaseItemId ?? track.word}`
  }

  watch(
    () => {
      const track = currentTrack()
      return track && track.availability !== 'revoked'
        ? `${account.currentAccount.value?.id ?? ''}\n${track.word}\n${track.releaseItemId ?? ''}`
        : null
    },
    () => {
      const track = currentTrack()
      void readingLike.bind(track && track.availability !== 'revoked'
        ? { word: track.word, releaseItemId: track.releaseItemId }
        : null)
    },
    { immediate: true },
  )
  watch([readingLike.status, readingLike.count, readingLike.likedByMe], ([status, count, liked]) => {
    const track = currentTrack()
    if (track && status === 'ready')
      cache.set(keyOf(track), { count, liked })
  })

  // Taps are ignored while loading by the like state itself, so nothing is dimmed meanwhile.
  const likeState = computed(() => {
    const track = currentTrack()
    const known = track ? cache.get(keyOf(track)) : undefined
    const loading = readingLike.status.value === 'loading'
    return {
      visible: readingLike.visible.value,
      count: loading ? known?.count ?? null : readingLike.count.value,
      liked: loading ? known?.liked ?? false : readingLike.likedByMe.value,
      disabled: false,
    }
  })

  function previewLike(track: LikedTrack) {
    if (track.availability === 'revoked')
      return null
    const known = cache.get(keyOf(track))
    return { visible: true, count: known?.count ?? null, liked: known?.liked ?? false, disabled: false }
  }

  return { likeState, previewLike, toggleLike: readingLike.toggle }
}
