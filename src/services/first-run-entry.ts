import type { WordbookPresence } from '@/domain/first-run'
import type { GoalPlan } from '@/domain/goal-plan'
import { ref } from 'vue'
import { useLearningData } from '@/data/learning'
import { decideFirstRunEntry, wordbookPresence } from '@/domain/first-run'
import { bootstrapApplication, isLearningSourceBound } from '@/services/application-bootstrap'
import { afterBrandIntro, isBrandIntroPending } from '@/services/brand-intro'
import { useAccountStore } from '@/stores/account'

const KEY_PREFIX = 'ctxa.onboarding.buddy-goal.v1.'
export const ONBOARDING_URL = '/pages/onboarding/index'
export const FIRST_WORDBOOK_URL = '/pages/wordbooks/index?entry=first-run'

export interface FirstRunEntryHost {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: unknown) => void
  navigateTo: (url: string, complete: (opened: boolean) => void) => void
}

/**
 * Opens a new account's first steps (ADR 0025): onboarding first, then the first wordbook choice.
 * A single in-flight guard keeps it from opening two pages at once.
 *
 * In legacy mode onboarding opens once per account. It counts as seen after the learner has handled it
 * (finished or left the page); within one app process it is never reopened, so leaving without
 * finishing does not bring it straight back. A required three-part questionnaire instead stays
 * pending until the repository confirms completion, regardless of local markers.
 */
export function createFirstRunEntry(host: FirstRunEntryHost) {
  const onboardingOpenedThisProcess = new Set<string>()
  let opening = false
  // While onboarding is on screen nothing else opens; it hands over to the wordbook step itself.
  let onboardingOnScreen = false

  function hasSeen(accountId: string): boolean {
    try {
      return host.getStorageSync(`${KEY_PREFIX}${accountId}`) === true
    }
    catch {
      return false
    }
  }

  function navigate(url: string, failed: () => void, onFailure?: () => void) {
    opening = true
    host.navigateTo(url, (opened) => {
      opening = false
      if (!opened) {
        failed()
        onFailure?.()
      }
    })
  }

  return {
    hasSeen,
    markSeen(accountId: string) {
      onboardingOnScreen = false
      try {
        host.setStorageSync(`${KEY_PREFIX}${accountId}`, true)
      }
      catch {
        // Storage failure only means onboarding may appear once more; it never blocks learning.
      }
    },
    leaveIncomplete(accountId: string) {
      onboardingOnScreen = false
      onboardingOpenedThisProcess.delete(accountId)
    },
    /** Returns true when a first-run page is opening (or already opening) for this account. */
    openIfNeeded(accountId: string, wordbook: WordbookPresence, goalState?: GoalPlan['onboarding'], onFailure?: () => void): boolean {
      if (opening || onboardingOnScreen)
        return true
      const onboardingSeen = goalState === 'required' ? false : goalState ? true : onboardingOpenedThisProcess.has(accountId) || hasSeen(accountId)
      const entry = decideFirstRunEntry({ onboardingSeen, wordbook })
      if (entry === 'none')
        return false
      if (entry === 'onboarding') {
        onboardingOpenedThisProcess.add(accountId)
        onboardingOnScreen = true
        navigate(ONBOARDING_URL, () => {
          onboardingOnScreen = false
          onboardingOpenedThisProcess.delete(accountId)
        }, onFailure)
      }
      else {
        // Keeps navigation history so the wordbook page itself decides what "back" means.
        navigate(FIRST_WORDBOOK_URL, () => {}, onFailure)
      }
      return true
    },
  }
}

const firstRunEntry = createFirstRunEntry({
  getStorageSync: key => uni.getStorageSync(key),
  setStorageSync: (key, value) => uni.setStorageSync(key, value),
  navigateTo: (url, complete) => uni.navigateTo({
    url,
    success: () => complete(true),
    fail: () => complete(false),
  }),
})

export const hasSeenOnboarding = firstRunEntry.hasSeen
export const markOnboardingSeen = firstRunEntry.markSeen
export const leaveGoalOnboardingIncomplete = firstRunEntry.leaveIncomplete

/*
 * The app entry decision. Only the primary-page shell asks (checkFirstRunEntry), when the session is
 * confirmed and whenever a primary page shows. After sign-in it reads the goal plan and the wordbook
 * list together, then opens onboarding, the first wordbook choice, or nothing. Until then the primary
 * pages stay behind the loading gate, so they never appear first and get replaced.
 *
 *   unknown --read--> decided --(none)--> pages shown
 *      |                  \--(open)--> gate held until a primary page shows again
 *      \--(failed/timeout)--> gate with retry; unknown is never treated as "nothing to do"
 */
// The account whose primary pages are behind the gate: while undecided, or while a first-run page
// it opened is covering them.
const gatedAccountId = ref<string | null>(null)
const failedAccountId = ref<string | null>(null)
// Reactive so the cold-start brand intro can wait on it.
const readingAccountId = ref<string | null>(null)
let introWaitingAccountId: string | null = null

export function isFirstRunDeciding(accountId: string | null | undefined): boolean {
  return !!accountId && gatedAccountId.value === accountId
}

/** The entry decision is still being read; once decided, the gate may stay for a navigation. */
export function isFirstRunReading(accountId: string | null | undefined): boolean {
  return !!accountId && readingAccountId.value === accountId
}

export function isFirstRunFailed(accountId: string | null | undefined): boolean {
  return !!accountId && failedAccountId.value === accountId
}

function release(accountId: string) {
  if (gatedAccountId.value === accountId)
    gatedAccountId.value = null
}

function isCurrent(accountId: string) {
  return useAccountStore().currentAccount.value?.id === accountId
}

/** Both facts the decision needs, read from the signed-in source rather than the pre-login placeholder. */
function decisionKnown() {
  const snapshot = useLearningData().getSnapshot()
  return snapshot.goalPlanReady && snapshot.wordbooksReady && isLearningSourceBound()
}

function decide(accountId: string) {
  gatedAccountId.value = accountId
  // Navigation waits for the brand intro so switching pages does not replay it.
  if (isBrandIntroPending()) {
    if (introWaitingAccountId !== accountId) {
      introWaitingAccountId = accountId
      afterBrandIntro(() => {
        if (introWaitingAccountId !== accountId)
          return
        introWaitingAccountId = null
        if (isCurrent(accountId) && decisionKnown())
          decide(accountId)
        else
          release(accountId)
      })
    }
    return
  }
  const snapshot = useLearningData().getSnapshot()
  // The gate is set first, since a failed navigation may report synchronously.
  const opening = firstRunEntry.openIfNeeded(accountId, wordbookPresence(snapshot), snapshot.goalPlan?.onboarding, () => release(accountId))
  if (!opening)
    release(accountId)
}

function read(accountId: string) {
  readingAccountId.value = accountId
  gatedAccountId.value = accountId
  const learning = useLearningData()
  bootstrapApplication()
    .then(() => Promise.all([learning.loadGoalPlan(), learning.loadWordbooks()]))
    .then(() => {
      readingAccountId.value = null
      if (!isCurrent(accountId))
        return release(accountId)
      if (decisionKnown())
        return decide(accountId)
      // Still unknown for this account: show the retry rather than letting the pages through.
      release(accountId)
      failedAccountId.value = accountId
    }, () => {
      readingAccountId.value = null
      release(accountId)
      if (isCurrent(accountId))
        failedAccountId.value = accountId
    })
}

/** The single entry trigger. Asking again also retries a failed read. */
export function checkFirstRunEntry(accountId: string) {
  if (failedAccountId.value === accountId)
    failedAccountId.value = null
  if (readingAccountId.value === accountId || introWaitingAccountId === accountId)
    return
  if (decisionKnown())
    decide(accountId)
  else
    read(accountId)
}

/** A primary page shows again, so a first-run page it opened has closed. */
export function releaseFirstRunGate(accountId: string) {
  if (readingAccountId.value !== accountId && introWaitingAccountId !== accountId)
    release(accountId)
}
