import type { AudioPlaybackState } from '@/services/audio-playback'
import { createAudioPlayer } from '@/adapters/audio'
import { useLearningData } from '@/data/learning'
import { createAudioPlayback } from '@/services/audio-playback'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

export function useAudioPlayback(onRevoked?: () => void) {
  const account = useAccountStore()
  const state = reactive<AudioPlaybackState>({ id: null, status: 'idle' })
  const playback = createAudioPlayback({
    issue: id => useLearningData().issueAudioPlayback(id),
    createPlayer: createAudioPlayer,
    onStateChange: next => Object.assign(state, next),
    onError: (error) => {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'RELEASE_REVOKED') {
        if (onRevoked)
          onRevoked()
        else
          showToast('内容已停用，请切换词本', 'error')
      }
      else {
        showToast('音频暂时无法播放，请重试', 'error')
      }
    },
  })
  onHide(playback.stop)
  onUnmounted(playback.stop)
  watch(() => account.session.value?.sessionId, playback.stop, { flush: 'sync' })
  return { ...playback, state }
}
