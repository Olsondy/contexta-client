import type { LearningWordTrack } from '@/domain/learning-content'
import { shallowRef } from 'vue'

export interface WordCardEntry {
  accountId: string
  wordbookId: string
  word: string
  label: string
  blocked: boolean
}

// Presentation selection shared by the word card and its navigation shortcut.
export const wordCardEntry = shallowRef<WordCardEntry | null>(null)
// The account whose learning page is still resolving its word card. Unknown is not "no shortcut":
// the dock keeps the shortcut's place, disabled, instead of reflowing when the card arrives.
export const wordCardEntryPending = shallowRef<string | null>(null)

export function wordCardEntryUrl(track: Pick<LearningWordTrack, 'word' | 'wordbookId' | 'availability'>) {
  return track.availability === 'revoked'
    ? '/pages/wordbooks/index'
    : `/pages/session/index?word=${encodeURIComponent(track.word)}&wordbook=${encodeURIComponent(track.wordbookId)}`
}
