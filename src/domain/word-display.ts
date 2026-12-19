import type { LearningWordTrack } from './learning-content'

export type WordAccent = 'us' | 'uk'

export interface WordPronunciation {
  accent: WordAccent
  label: '美' | '英'
  phonetic: string
  audioAssetId: string | null
}

/** The word's own size on the card back and the practice header (Client ADR 0044 §1). */
export function wordDisplaySize(word: string): 28 | 25 | 22 {
  const length = word.length
  return length >= 16 ? 22 : length >= 13 ? 25 : 28
}

/** American then British (ADR 0042); only accents with audio, or the American spelling alone. */
export function wordPronunciations(phonetics: LearningWordTrack['phonetics']): WordPronunciation[] {
  const options: WordPronunciation[] = [
    { accent: 'us', label: '美', phonetic: phonetics.us, audioAssetId: phonetics.usAudioAssetId ?? null },
    { accent: 'uk', label: '英', phonetic: phonetics.uk, audioAssetId: phonetics.ukAudioAssetId ?? null },
  ]
  const voiced = options.filter(option => option.audioAssetId)
  return voiced.length ? voiced : [{ ...options[0], audioAssetId: null }]
}
