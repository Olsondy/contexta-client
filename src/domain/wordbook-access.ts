import type { WordbookId } from '@/domain/wordbooks'

/**
 * Paid wordbooks (Client ADR 0043 §2, Server ADR 0104): without an entitlement only the first
 * `trialWordCount` words are learnable. Whether a word is locked always comes from the Server.
 */
export interface WordbookAccess {
  accessTier?: 'free' | 'paid'
  trialWordCount?: number | null
  /** Absent on the public catalog; `trial` means the account has no entitlement for this wordbook. */
  learnable?: 'all' | 'trial'
}

/** A word the account cannot study yet: only its summary is known, never its card or questions. */
export interface LockedWord {
  wordbookId: WordbookId
  releaseItemId: string
  wordId: string
  word: string
  position: number
  /** Part of speech and meaning stay visible on locked words (Client ADR 0043 §2). */
  senses: Array<{ partOfSpeech: string, meaning: string }>
  meaning: string
  /** Phonetics stay visible too; the wordbook detail lists them beside the word (#134). */
  phonetics: { us: string, uk: string }
  questionCount: number
}

export function isTrialOnly(wordbook: WordbookAccess | null | undefined): boolean {
  return wordbook?.accessTier === 'paid' && wordbook.learnable === 'trial'
}

/**
 * Whether the catalog sells anything: memberships cover paid wordbooks only, so the open-membership
 * entries appear with the first published one (Client ADR 0043 §3). A revoked wordbook does not count.
 */
export function hasPaidWordbook(
  wordbooks: ReadonlyArray<WordbookAccess & { availability?: 'available' | 'revoked' }>,
): boolean {
  return wordbooks.some(wordbook => wordbook.accessTier === 'paid' && wordbook.availability !== 'revoked')
}

/** The access state a wordbook surface shows: free books show nothing. */
export type WordbookAccessBadge = { kind: 'trial', trialWordCount: number } | { kind: 'unlocked' } | null

export function wordbookAccessBadge(wordbook: WordbookAccess | null | undefined): WordbookAccessBadge {
  if (wordbook?.accessTier !== 'paid')
    return null
  if (wordbook.learnable === 'all')
    return { kind: 'unlocked' }
  return { kind: 'trial', trialWordCount: wordbook.trialWordCount ?? 0 }
}

export function isLockedWord(
  lockedWords: readonly LockedWord[],
  key: { wordbookId: WordbookId, word: string },
): boolean {
  return lockedWords.some(item => item.wordbookId === key.wordbookId && item.word === key.word)
}
