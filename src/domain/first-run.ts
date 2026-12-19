// The single decision behind a new account's first steps (ADR 0025): onboarding (daily goal, then a
// buddy) comes first, the first wordbook choice second, and an account that already learns is left
// where it is. Every first-run trigger asks this one question, so they never race each other.

/**
 * Whether the account has a current wordbook. `empty` means the list was read and holds nothing to choose;
 * `unknown` means it has not been read (or the read failed).
 */
export type WordbookPresence = 'present' | 'missing' | 'empty' | 'unknown'

export type FirstRunEntry = 'onboarding' | 'wordbooks' | 'none'

export function decideFirstRunEntry(state: { onboardingSeen: boolean, wordbook: WordbookPresence }): FirstRunEntry {
  if (!state.onboardingSeen)
    return 'onboarding'
  return state.wordbook === 'missing' ? 'wordbooks' : 'none'
}

/**
 * Where onboarding hands over: an account without a wordbook goes on to the first wordbook choice;
 * one that already has a wordbook, or finds none published, goes back to the page it came from.
 * When the list could not be read, the wordbook page is the safe next step: it can retry the read,
 * and leaves for the learning root itself if the list turns out to be empty.
 */
export function decideAfterOnboarding(wordbook: WordbookPresence): 'wordbooks' | 'back' {
  return wordbook === 'present' || wordbook === 'empty' ? 'back' : 'wordbooks'
}

/** Reads presence from a learning snapshot without depending on its full shape. */
export function wordbookPresence(state: {
  wordbooksReady: boolean
  wordbooks: readonly unknown[]
  activeWordbookId: string | null
}): WordbookPresence {
  if (state.activeWordbookId)
    return 'present'
  if (!state.wordbooksReady)
    return 'unknown'
  // No selectable wordbook at all: nothing to choose, so the account is not sent anywhere.
  return state.wordbooks.length > 0 ? 'missing' : 'empty'
}
