import { ref } from 'vue'

/**
 * The home's progress drawer (Client ADR 0042), shared with the dock's centre button. The drawer lives
 * on the learning home only; other tabs ask for it, switch to the home, and the home opens it once.
 */
export const progressDrawerOpen = ref(false)
/** Another tab asked for the drawer; the home consumes this once when it shows. */
export const progressDrawerRequested = ref(false)
/** Unfinished groups of the current wordbook, for the button's badge; owned by one account. */
export const progressDrawerCount = ref<{ accountId: string, count: number } | null>(null)
