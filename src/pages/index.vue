<script setup lang="ts">
import type { WordFanCard, WordFanFrame } from '@/components/ctxa/WordFan.vue'
import type { WordCardProgress } from '@/data/learning/models'
import type { ResumeEntry } from '@/domain/resume'
import type { WordbookId } from '@/domain/wordbooks'
import { progressDrawerCount, progressDrawerOpen, progressDrawerRequested } from '@/composables/progressDrawer'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useAudioPlayback } from '@/composables/useAudioPlayback'
import { useCardReadingLike } from '@/composables/useCardReadingLike'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { usePageBlurTransition } from '@/composables/usePageBlurTransition'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { wordCardEntry, wordCardEntryPending, wordCardEntryUrl } from '@/composables/wordCardEntry'
import { useLearningData } from '@/data/learning'
import { getAccountOperationMessage } from '@/domain/account'
import { getTrackLearningPriority } from '@/domain/learning-content'
import { learningPriorityLevels, learningPriorityMeta, learningPrioritySheetSubtitle, learningPrioritySheetTitle } from '@/domain/learning-priority'
import { groupResumeEntries } from '@/domain/resume'
import { getWordCardActionLabel } from '@/domain/word-card'
import { groupOfIndex, groupRange, randomOtherGroupIndex, restoreWordIndex, stepGroupIndex, stepWordIndex, wordIdentity } from '@/domain/word-group'
import { isLockedWord, isTrialOnly } from '@/domain/wordbook-access'
import { needsWordbookSelection } from '@/domain/wordbooks'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { openWordbookUnlock, WORDBOOK_UNLOCK_ACTION } from '@/services/wordbook-unlock'
import { useAccountStore } from '@/stores/account'
import { usePreferenceStore } from '@/stores/preferences'

definePage({
  type: 'home',
  layout: false,
})

const learning = useLearningData()
const audio = useAudioPlayback()
const account = useAccountStore()
const preferences = usePreferenceStore()
const pageCanvasStyle = usePageCanvas()
const learningLoading = ref(true)
const learningError = ref('')
const loginRequired = computed(() => !account.isAuthenticated.value)
const openLogin = useLoginEntry()
const learningSnapshot = useLearningSnapshot(learning)
const activeWordbookId = computed<WordbookId>(() => (
  learningSnapshot.value.activeWordbookId ?? learningSnapshot.value.wordbooks[0]?.id ?? ''
))
const currentWordbook = computed(() => (
  learningSnapshot.value.wordbooks.find(wordbook => wordbook.id === activeWordbookId.value)
  ?? null
))
const words = computed(() => {
  if (loginRequired.value)
    return []
  const matchingTracks = learningSnapshot.value.wordTracks.filter(track => (
    track.wordbookId === activeWordbookId.value
  ))
  return matchingTracks
})
const completedWordCount = computed(() => (
  learningSnapshot.value.progress?.completedWordCount ?? currentWordbook.value?.completedWordCount ?? 0
))
const vocabularyTotal = computed(() => (
  learningSnapshot.value.progress?.vocabularyTotal ?? currentWordbook.value?.vocabularyTotal ?? 0
))
let learningLoadPromise: Promise<void> | undefined

// Whether the learning page is on screen; late results must not act on a hidden page.
const pageVisible = ref(false)

const { motionAllowed, motionClasses, phase: motionPhase } = usePageBlurTransition('learn', () => (
  account.sessionConfirmation.value !== 'checking' && account.sessionConfirmation.value !== 'unavailable'
))
const reducedMotion = !motionAllowed
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

// One position for the whole home (Client ADR 0042): the fan shows its group, an opened card shows the word.
const currentIndex = ref(0)
const relatedSheetOpen = ref(false)
const priorityHelpOpen = ref(false)
const savingBookmark = ref(false)
const displayedCompletedWordCount = ref(motionAllowed ? 0 : completedWordCount.value)
const completedCountAnimating = ref(false)
const pageMounted = ref(false)
let countupTimer: ReturnType<typeof setTimeout> | undefined

// A trial-only paid wordbook deals its trial words, then one unlock card as a group of its own, so it
// sits centred instead of in a slot that only peeks from the screen edge (Client ADR 0043 §2).
const lockedWords = computed(() => (
  loginRequired.value ? [] : learningSnapshot.value.lockedWords.filter(word => word.wordbookId === activeWordbookId.value)
))
const unlockCard = computed(() => {
  const wordbook = currentWordbook.value
  if (!words.value.length || !lockedWords.value.length || !isTrialOnly(wordbook))
    return null
  return {
    remainingWordCount: lockedWords.value.length,
    trialWordCount: wordbook?.trialWordCount ?? words.value.length,
    action: WORDBOOK_UNLOCK_ACTION,
  }
})
// Positions in the fan: the words, then the unlock card at `words.length` when there is one.
const deckLength = computed(() => words.value.length + (unlockCard.value ? 1 : 0))
const onUnlockCard = computed(() => Boolean(unlockCard.value) && currentIndex.value >= words.value.length)
const currentWord = computed(() => {
  if (!words.value.length)
    return null
  // On the unlock card the last trial word stays current, so the word-level state keeps a subject.
  return words.value[onUnlockCard.value ? words.value.length - 1 : currentIndex.value % words.value.length]
})
// Revoked content keeps only the base meaning (ADR 0029), so the entry is hidden there too.
const relatedVocabulary = computed(() => (
  currentWord.value && currentWord.value.availability !== 'revoked' ? currentWord.value.relatedVocabulary : []
))
const learningViewState = computed(() => {
  if (loginRequired.value)
    return 'login'
  // Published wordbooks but none chosen yet: the page offers the choice instead of sending the learner away.
  if (needsWordbookSelection(learningSnapshot.value))
    return 'choose'
  if (currentWord.value)
    return 'content'
  if (learningError.value)
    return 'error'
  if (learningLoading.value || !learningSnapshot.value.ready)
    return 'loading'
  return 'empty'
})
// The drawer only exists over a word card. When there is none (signed out, nothing to learn, a failed
// read), an open request is dropped at once, so the dock's button never shows "open" over nothing.
watch([progressDrawerOpen, learningViewState], ([open, state]) => {
  if (open && state !== 'content' && state !== 'loading')
    progressDrawerOpen.value = false
}, { flush: 'sync' })
// A failed read is still unknown, not a missing shortcut: the dock keeps the shortcut slot until a
// retry settles it, so a later success does not reflow the bar.
watch([learningViewState, () => account.currentAccount.value?.id], ([state, accountId]) => {
  wordCardEntryPending.value = accountId && (state === 'loading' || state === 'error') ? accountId : null
}, { immediate: true, flush: 'sync' })
// Empty and failed reads draw a line illustration across the title and fan areas (login keeps its card).
const learningPlaceholderDrawn = computed(() => (
  learningViewState.value === 'empty' || learningViewState.value === 'error' || learningViewState.value === 'choose'
))
// The four page-motion layers stay mounted. Only their contents crossfade after a visible wait.
const learningHandoff = ref(false)
watch(learningViewState, (state, previous) => {
  if (state === 'loading')
    learningHandoff.value = false
  else if (previous === 'loading')
    learningHandoff.value = pageVisible.value && motionPhase.value !== 'prepared'
})
// The wordbook and its progress arrive before the words, so the name and the count do not wait for them.
const overviewReady = computed(() => learningViewState.value === 'content' || (
  learningViewState.value === 'loading' && Boolean(currentWordbook.value) && learningSnapshot.value.progressReady
))
const overviewHandoff = ref(false)
watch(overviewReady, (ready) => {
  overviewHandoff.value = ready && pageVisible.value && motionPhase.value !== 'prepared'
  if (ready && pageMounted.value)
    animateCompletedCount(completedWordCount.value)
}, { flush: 'sync' })
// The blank cards are the word cards before their words. When there turns out to be nothing to deal they
// stay just long enough to fade under the drawing.
const fanWaiting = computed(() => learningViewState.value === 'loading')
const fanRendered = computed(() => Boolean(currentWord.value) || fanWaiting.value || (learningHandoff.value && learningPlaceholderDrawn.value))
watch(() => [currentWord.value?.releaseItemId, currentWord.value?.word, currentWord.value?.availability, activeWordbookId.value], () => audio.stop(), { flush: 'sync' })
const currentWordProgress = ref<WordCardProgress | null>(null)
const wordProgressLoading = ref(false)
let wordProgressRequest = 0
let wordProgressKey = ''
// Progress already read while the home is on screen, per account and word content. Swiping back to a word
// shows its known action at once and refreshes quietly. Cleared on hide: practice changes it.
const progressCache = new Map<string, WordCardProgress>()
function progressKey(accountId: string | undefined, track: { wordbookId: string, releaseId?: string, releaseItemId?: string, word: string, availability?: string }) {
  return JSON.stringify([accountId, track.wordbookId, track.releaseId, track.releaseItemId, track.word, track.availability])
}
watch(
  [
    () => pageVisible.value && learningSnapshot.value.ready && !loginRequired.value,
    () => account.currentAccount.value?.id,
    activeWordbookId,
    () => currentWord.value?.releaseId,
    () => currentWord.value?.releaseItemId,
    () => currentWord.value?.word,
    () => currentWord.value?.availability,
  ],
  async ([ready, accountId, wordbookId, releaseId, releaseItemId, word, availability]) => {
    const request = ++wordProgressRequest
    const key = JSON.stringify([accountId, wordbookId, releaseId, releaseItemId, word, availability])
    // onHide runs before the outgoing page finishes its navigation animation. Invalidate pending
    // reads, but keep the last rendered state unless the account or displayed content has changed.
    if (!pageVisible.value && key === wordProgressKey)
      return
    // Refresh the same card in place; only a different owner/content loses its confirmed label.
    if (key !== wordProgressKey || loginRequired.value)
      currentWordProgress.value = progressCache.get(key) ?? null
    wordProgressKey = key
    wordProgressLoading.value = false
    if (!ready || !accountId || !wordbookId || !word || availability === 'revoked')
      return
    // A known action stays usable while it refreshes; only an unknown one waits.
    wordProgressLoading.value = !progressCache.has(key)
    try {
      // Existing cards can fetch progress alongside the wordbook refresh, after account binding.
      await bootstrapApplication()
      if (request !== wordProgressRequest)
        return
      const progress = await learning.getWordCardProgress({ wordbookId, word })
      // An unknown result (null) is never remembered as a confirmed action.
      if (pageVisible.value && progress)
        progressCache.set(key, progress)
      if (request === wordProgressRequest)
        currentWordProgress.value = progress
    }
    catch {
      // Unknown progress must not be presented as a confirmed new word.
      if (request === wordProgressRequest)
        currentWordProgress.value = null
    }
    finally {
      if (request === wordProgressRequest)
        wordProgressLoading.value = false
    }
  },
  { immediate: true },
)
const entryLoading = computed(() => currentWord.value?.availability !== 'revoked' && (learningLoading.value || wordProgressLoading.value))
const bookmarkedWords = computed(() => new Set(learningSnapshot.value.bookmarks.map(bookmark => bookmark.word)))
const saved = computed(() => Boolean(currentWord.value && bookmarkedWords.value.has(currentWord.value.word)))
const examButtonLabel = computed(() => {
  if (!currentWord.value)
    return ''
  if (currentWord.value.availability === 'revoked')
    return '内容已停用 · 切换词本'
  return getWordCardActionLabel(currentWordProgress.value)
})
const entryDisplayLabel = computed(() => (
  entryLoading.value ? '正在同步学习状态…' : examButtonLabel.value
))

/* ---------- Word groups (Client ADR 0042) ---------- */
const groupBounds = computed(() => groupRange(groupOfIndex(currentIndex.value), deckLength.value))
const groupKey = computed(() => (
  words.value.length ? `${activeWordbookId.value}:${groupBounds.value[0]}:${deckLength.value}` : ''
))
const fanDirection = ref<1 | -1>(1)
// The opened word stays rendered until it has folded back into its card.
const detailRendered = ref(false)
const fanCards = computed<WordFanCard[]>(() => {
  const [start, end] = groupBounds.value
  const cards: WordFanCard[] = words.value.slice(start, end).map(track => ({
    key: `${track.releaseItemId ?? track.wordId ?? ''}:${track.word}`,
    word: track.word,
    saved: bookmarkedWords.value.has(track.word),
    priority: getTrackLearningPriority(track, currentWordbook.value?.exam) ?? null,
  }))
  if (unlockCard.value && end > words.value.length)
    cards.push({ key: 'unlock', word: '', saved: false, priority: null, unlock: unlockCard.value })
  return cards
})
// Client ADR 0045: the home page names the wordbook only; purpose and theme belong to the picker and detail.
const wordbookCaption = computed(() => currentWordbook.value?.title ?? '')
const wordbookName = computed(() => currentWordbook.value?.englishTitle || currentWordbook.value?.title || '')
const canChangeGroup = computed(() => groupBounds.value[1] - groupBounds.value[0] < deckLength.value)

function changeGroup(direction: 1 | -1) {
  if (!canChangeGroup.value || detailRendered.value)
    return
  fanDirection.value = direction
  currentIndex.value = stepGroupIndex(currentIndex.value, direction, deckLength.value)
}

function shuffleGroup() {
  if (!canChangeGroup.value || detailRendered.value)
    return
  fanDirection.value = 1
  currentIndex.value = randomOtherGroupIndex(currentIndex.value, deckLength.value, Math.random)
}

// The last word seen is a device convenience per wordbook; it is restored by identity, never by index.
const restoredWordbookId = ref('')
function restorePosition() {
  const wordbookId = activeWordbookId.value
  if (!wordbookId || !words.value.length)
    return
  const lastWord = preferences.state.value.lastWords[wordbookId]
  // A word locked again after an entitlement ended resumes at the unlock card.
  currentIndex.value = unlockCard.value && lastWord && isLockedWord(lockedWords.value, { wordbookId, word: lastWord.word })
    ? words.value.length
    : restoreWordIndex(words.value, lastWord)
  restoredWordbookId.value = wordbookId
}
// The same wordbook can shrink when an entitlement ends; a position past the end falls back to the
// unlock card. After a redemption it grows instead, and the unlock position becomes the next words.
watch(deckLength, (length) => {
  if (length && currentIndex.value >= length)
    currentIndex.value = unlockCard.value ? words.value.length : 0
})
watch([activeWordbookId, () => words.value.length], ([wordbookId, count]) => {
  if (count && wordbookId !== restoredWordbookId.value)
    restorePosition()
}, { immediate: true })
watch(currentWord, (track) => {
  if (track && restoredWordbookId.value === track.wordbookId)
    preferences.rememberWord(track.wordbookId, wordIdentity(track))
})

/* ---------- An opened word ---------- */
const fan = ref<{ cardFrame: (index: number) => Promise<WordFanFrame | null> } | null>(null)
const wordbookTitle = ref<{ compactBottom: () => number } | null>(null)
const detailOpen = ref(false)
const detailFrame = ref<WordFanFrame | null>(null)
const detailNudge = ref(0)
const openedFanIndex = computed(() => (detailRendered.value ? currentIndex.value - groupBounds.value[0] : null))
const previousWord = computed(() => (words.value.length > 1 ? words.value[stepWordIndex(currentIndex.value, -1, words.value.length)] : null))
const nextWord = computed(() => (words.value.length > 1 ? words.value[stepWordIndex(currentIndex.value, 1, words.value.length)] : null))
// One more on each side waits off screen, so the next neighbour slides in rather than popping in.
const previousWord2 = computed(() => (words.value.length > 1 ? words.value[(currentIndex.value - 2 + words.value.length * 2) % words.value.length] : null))
const nextWord2 = computed(() => (words.value.length > 1 ? words.value[(currentIndex.value + 2) % words.value.length] : null))
const currentPriorityLevel = computed(() => (
  currentWord.value ? getTrackLearningPriority(currentWord.value, currentWordbook.value?.exam) ?? null : null
))
let nudgeTimer: ReturnType<typeof setTimeout> | undefined

// The cards beside an opened word read their progress ahead, so a swipe lands on a ready action.
const prefetching = new Set<string>()
watch([detailOpen, previousWord, nextWord], ([open]) => {
  const accountId = account.currentAccount.value?.id
  if (!open || !accountId || !pageVisible.value || loginRequired.value)
    return
  for (const track of [previousWord.value, nextWord.value]) {
    if (!track || track.availability === 'revoked')
      continue
    const key = progressKey(accountId, track)
    if (progressCache.has(key) || prefetching.has(key))
      continue
    prefetching.add(key)
    learning.getWordCardProgress({ wordbookId: track.wordbookId, word: track.word })
      .then((progress) => {
        if (progress && pageVisible.value && account.currentAccount.value?.id === accountId)
          progressCache.set(key, progress)
      })
      .catch(() => {})
      .finally(() => prefetching.delete(key))
  }
})

// When the last card tap happened, so the same tap reaching the home does not fold the drawer.
let lastCardTap = 0

async function openWord(index: number) {
  lastCardTap = Date.now()
  if (detailRendered.value)
    return
  if (groupBounds.value[0] + index >= words.value.length) {
    openWordbookUnlock(activeWordbookId.value)
    return
  }
  currentIndex.value = groupBounds.value[0] + index
  detailFrame.value = await fan.value?.cardFrame(index) ?? null
  detailRendered.value = true
  detailOpen.value = true
  if (!preferences.state.value.wordSwipeHintShown && words.value.length > 1 && !reducedMotion) {
    nudgeTimer = setTimeout(() => {
      if (!detailOpen.value)
        return
      detailNudge.value++
      preferences.markWordSwipeHintShown()
    }, 760)
  }
}

async function closeWord() {
  if (!detailOpen.value)
    return
  const index = currentIndex.value - groupBounds.value[0]
  detailFrame.value = await fan.value?.cardFrame(index) ?? detailFrame.value
  detailOpen.value = false
}

function onDetailClosed() {
  detailRendered.value = false
}

// Changing word inside an opened card; crossing a group re-deals the fan behind it without animation.
function stepDetail(direction: 1 | -1) {
  if (words.value.length < 2)
    return
  fanDirection.value = direction
  currentIndex.value = stepWordIndex(currentIndex.value, direction, words.value.length)
}

function animateCompletedCount(target: number, delay = 0, start = displayedCompletedWordCount.value) {
  if (countupTimer)
    clearTimeout(countupTimer)

  if (!motionAllowed || start === target) {
    displayedCompletedWordCount.value = target
    completedCountAnimating.value = false
    return
  }

  const duration = 460
  completedCountAnimating.value = true

  countupTimer = setTimeout(() => {
    const startedAt = Date.now()
    const difference = target - start

    function advanceCount() {
      const progress = Math.min((Date.now() - startedAt) / duration, 1)
      const easedProgress = 1 - (1 - progress) ** 3
      displayedCompletedWordCount.value = Math.round(start + difference * easedProgress)

      if (progress < 1) {
        countupTimer = setTimeout(advanceCount, 32)
        return
      }

      displayedCompletedWordCount.value = target
      completedCountAnimating.value = false
    }

    advanceCount()
  }, delay)
}

async function syncActiveWordbook(force = false) {
  if (learningLoadPromise)
    return learningLoadPromise

  learningLoadPromise = (async () => {
    learningLoading.value = true
    learningError.value = ''
    const previousWordbookId = learningSnapshot.value.activeWordbookId
    try {
      await bootstrapApplication({ force })
      learningSnapshot.value = await learning.loadLearning()
    }
    catch {
      learningError.value = loginRequired.value
        ? '登录后查看你的学习内容。'
        : '暂时无法加载学习内容，请稍后重试。'
      return
    }

    const storedWordbook = learningSnapshot.value.activeWordbookId
    if (!storedWordbook)
      return
    if (storedWordbook !== previousWordbookId) {
      restoredWordbookId.value = ''
      restorePosition()

      if (pageMounted.value)
        animateCompletedCount(completedWordCount.value)
      else if (!motionAllowed)
        displayedCompletedWordCount.value = completedWordCount.value
    }
  })().finally(() => {
    learningLoading.value = false
    learningLoadPromise = undefined
  })

  return learningLoadPromise
}

function openWordbookChoice() {
  uni.navigateTo({ url: '/pages/wordbooks/index?from=learn' })
}

function ensureActiveWordbook() {
  if (!learningSnapshot.value.ready)
    return
  if (!learningSnapshot.value.activeWordbookId)
    return

  return true
}

onLoad(() => void syncActiveWordbook())
onShow(() => {
  void syncActiveWordbook()
  pageVisible.value = true
  // Another tab's centre button asked for the drawer: open it once here.
  if (progressDrawerRequested.value) {
    progressDrawerRequested.value = false
    progressDrawerOpen.value = true
  }
  void loadDrawerEntries()
})
onHide(() => {
  pageVisible.value = false
  progressCache.clear()
  progressDrawerOpen.value = false
})

onMounted(() => {
  pageMounted.value = true
  animateCompletedCount(completedWordCount.value, 150, 0)
})

watch(detailOpen, () => {
  audio.stop()
})

// Client ADR 0037: the like belongs to the word on screen; revoked content cannot be liked.
const readingLike = useCardReadingLike({
  load: reading => learning.getCardReadingLike(reading),
  save: input => learning.setCardReadingLike(input),
  onSaveFailed: () => showToast('点赞未保存，请稍后重试', 'error'),
})
watch(
  () => {
    const word = currentWord.value
    return word && word.availability !== 'revoked'
      ? `${account.currentAccount.value?.id ?? ''}\n${word.word}\n${word.releaseItemId ?? ''}`
      : null
  },
  () => {
    const word = currentWord.value
    void readingLike.bind(word && word.availability !== 'revoked'
      ? { word: word.word, releaseItemId: word.releaseItemId }
      : null)
  },
  { immediate: true },
)
// The like stays put while swiping: each word's last known count and own like are remembered on this
// page, previews show them, and the live card shows them until its fresh read arrives (only the number
// moves). Taps are ignored while loading by the like state itself, so nothing is dimmed meanwhile.
const likeCache = new Map<string, { count: number | null, liked: boolean }>()
function likeKey(track: { word: string, releaseItemId?: string }) {
  return `${account.currentAccount.value?.id ?? ''}\n${track.releaseItemId ?? track.word}`
}
watch([readingLike.status, readingLike.count, readingLike.likedByMe], ([status, count, liked]) => {
  const track = currentWord.value
  if (track && status === 'ready')
    likeCache.set(likeKey(track), { count, liked })
})
const likeState = computed(() => {
  const known = currentWord.value ? likeCache.get(likeKey(currentWord.value)) : undefined
  const loading = readingLike.status.value === 'loading'
  return {
    visible: readingLike.visible.value,
    count: loading ? known?.count ?? null : readingLike.count.value,
    liked: loading ? known?.liked ?? false : readingLike.likedByMe.value,
    disabled: false,
  }
})
function previewLike(track: { word: string, releaseItemId?: string, availability?: string }) {
  if (track.availability === 'revoked')
    return null
  const known = likeCache.get(likeKey(track))
  return { visible: true, count: known?.count ?? null, liked: known?.liked ?? false, disabled: false }
}
const audioState = computed(() => ({ id: audio.state.id, status: audio.state.status }))

watch([currentWord, examButtonLabel, entryLoading, () => account.currentAccount.value?.id], () => {
  const accountId = account.currentAccount.value?.id
  const track = currentWord.value
  wordCardEntry.value = accountId && track
    ? {
        accountId,
        wordbookId: track.wordbookId,
        word: track.word,
        label: examButtonLabel.value,
        blocked: entryLoading.value,
      }
    : null
}, { immediate: true, flush: 'sync' })

// The sheets belong to the word they were opened for.
watch(() => currentWord.value?.word, () => {
  relatedSheetOpen.value = false
  priorityHelpOpen.value = false
})

onUnmounted(() => {
  wordProgressRequest++
  if (countupTimer)
    clearTimeout(countupTimer)
  if (nudgeTimer)
    clearTimeout(nudgeTimer)
})

function startExam() {
  if (entryLoading.value || !currentWord.value)
    return

  if (!ensureActiveWordbook())
    return

  uni.navigateTo({ url: wordCardEntryUrl(currentWord.value) })
}

async function toggleSaved() {
  if (savingBookmark.value || !currentWord.value)
    return

  savingBookmark.value = true
  try {
    learningSnapshot.value = await learning.toggleBookmark({
      wordbookId: activeWordbookId.value,
      word: currentWord.value.word,
    })
  }
  catch (error) {
    showToast(getAccountOperationMessage(error, '收藏未保存，请稍后重试。'), 'error')
  }
  finally {
    savingBookmark.value = false
  }
}

// The fan's height follows the screen: tall phones get the full card, short ones a smaller one.
function initialFanHeight() {
  try {
    const { windowHeight } = uni.getWindowInfo()
    return Math.max(240, Math.min(362, Math.round(windowHeight * 0.44)))
  }
  catch {
    return 320
  }
}
const fanHeight = initialFanHeight()
// The fan reaches both screen edges, past the page's 16px gutters.
function initialFanWidth() {
  try {
    return uni.getWindowInfo().windowWidth
  }
  catch {
    return 375
  }
}
const fanWidth = initialFanWidth()
// The empty / failed drawing: as wide as the fan allows, kept short enough on small screens that the copy
// and the reload button still fit between the top bar and the hint row.
const placeholderDrawingWidth = Math.round(Math.min(320, fanWidth * 0.8, fanHeight * 0.9))

/* ---------- Progress drawer (Client ADR 0042) ---------- */
// The drawer rises from the dock's centre button. Above it the title folds to one line, the fan shrinks
// and moves up under it, and the hint follows; the drawer then takes the room left below the hint.
const DRAWER_CARD_SCALE = 0.56
const pageInstance = getCurrentInstance()
const drawerEntries = ref<ResumeEntry[]>([])
const drawerLoading = ref(false)
const drawerFailed = ref(false)
const drawerNow = ref(new Date())
const drawerSections = computed(() => groupResumeEntries(drawerEntries.value, drawerNow.value))
const drawerShown = computed(() => progressDrawerOpen.value && !loginRequired.value && Boolean(currentWord.value))
const drawerLayout = ref<{ lift: number, hintShift: number, height: number } | null>(null)
const drawerCompact = computed(() => drawerShown.value && Boolean(drawerLayout.value))
let drawerRequest = 0

async function loadDrawerEntries() {
  const accountId = account.currentAccount.value?.id
  const wordbookId = activeWordbookId.value
  if (!accountId || !wordbookId || loginRequired.value)
    return
  const request = ++drawerRequest
  drawerLoading.value = true
  drawerFailed.value = false
  try {
    await bootstrapApplication()
    const entries = await learning.listResumeEntries(wordbookId)
    if (request !== drawerRequest || account.currentAccount.value?.id !== accountId)
      return
    drawerEntries.value = entries
    drawerNow.value = new Date()
    progressDrawerCount.value = { accountId, count: entries.length }
  }
  catch {
    if (request === drawerRequest)
      drawerFailed.value = true
  }
  finally {
    if (request === drawerRequest)
      drawerLoading.value = false
  }
}

function measureDrawerLayout(): Promise<void> {
  return new Promise((resolve) => {
    uni.createSelectorQuery()
      .in(pageInstance?.proxy)
      .select('.learning-title')
      .boundingClientRect(() => {})
      .select('.learning-fan')
      .boundingClientRect(() => {})
      .exec((results) => {
        const [titleBox, fanBox] = (results ?? []) as Array<{ top?: number, bottom?: number, height?: number } | null>
        if (titleBox?.top === undefined || fanBox?.top === undefined || !fanBox.height) {
          resolve()
          return
        }
        let windowHeight = 0
        try {
          windowHeight = uni.getWindowInfo().windowHeight
        }
        catch {}
        const cardHeight = Math.max(160, Math.min(fanBox.height - 18, 344))
        const base = fanBox.height - cardHeight - 10
        const scale = DRAWER_CARD_SCALE
        // The cards tuck in 14px under the one-line title's real bottom, descenders included.
        const targetTop = titleBox.top + (wordbookTitle.value?.compactBottom() ?? 64) + 14
        const visualTop = fanBox.top + base + cardHeight * (1 - scale) / 2
        const lift = Math.max(0, visualTop - targetTop)
        const cardsBottom = targetTop + cardHeight * scale + 14
        const hintShift = Math.max(0, fanBox.top + fanBox.height - (cardsBottom + 6))
        const drawerTop = cardsBottom + 6 + 26 + 24
        drawerLayout.value = { lift, hintShift, height: Math.max(220, (windowHeight || drawerTop + 300) - drawerTop) }
        resolve()
      })
  })
}

watch(drawerShown, async (shown) => {
  if (!shown)
    return
  drawerNow.value = new Date()
  if (!drawerLayout.value)
    await measureDrawerLayout()
  void loadDrawerEntries()
})
watch(() => account.currentAccount.value?.id, () => {
  drawerEntries.value = []
  drawerLayout.value = null
})
// Another wordbook has another title length, so the drawer layout is measured again.
watch(wordbookName, () => drawerLayout.value = null)
// The badge needs the count before the drawer is ever opened: read it once the account and wordbook are known.
watch([() => account.currentAccount.value?.id, activeWordbookId, loginRequired], () => {
  if (pageVisible.value)
    void loadDrawerEntries()
})

const fanLiftStyle = computed(() => ({
  transform: drawerCompact.value ? `translate3d(0, ${-drawerLayout.value!.lift}px, 0)` : 'translate3d(0, 0, 0)',
}))
const hintLiftStyle = computed(() => ({
  transform: drawerCompact.value ? `translate3d(0, ${-drawerLayout.value!.hintShift}px, 0)` : 'translate3d(0, 0, 0)',
}))

// A tap on the home outside a card folds the drawer back (a card tap opens the word instead).
function onHomeTap() {
  if (drawerShown.value && Date.now() - lastCardTap > 300)
    progressDrawerOpen.value = false
}

function continueEntry(entry: ResumeEntry) {
  if (entry.locked) {
    openWordbookUnlock(entry.wordbookId)
    return
  }
  uni.navigateTo({
    url: wordCardEntryUrl({ word: entry.word, wordbookId: entry.wordbookId, availability: 'available' }),
    fail: () => showToast('暂时无法进入练习，请重试', 'error'),
  })
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell active-nav="learn" brand-intro-enabled :header-scrolled="headerScrolled">
    <view
      class="learning-page relative min-h-0 flex flex-1 flex-col px-[16px] pb-ctxa-2 ctxa-page-motion"
      :class="motionClasses"
      @tap="onHomeTap"
    >
      <!-- Top bar: a quiet way to another group, and how much of the wordbook is fully learnt. -->
      <view class="learning-topbar mt-[4px] h-[44px] flex flex-none items-center justify-between ctxa-motion-layer ctxa-stagger-0">
        <view
          v-if="currentWord || fanWaiting"
          class="learning-shuffle min-h-[44px] inline-flex items-center gap-[6px] text-[13px] text-ctxa-ink-secondary font-700"
          :class="{ 'opacity-40': !canChangeGroup }"
          hover-class="learning-shuffle--pressed"
          role="button"
          :aria-disabled="!canChangeGroup ? 'true' : undefined"
          aria-label="随机换一组单词"
          @tap.stop="shuffleGroup"
        >
          <view class="i-hugeicons-shuffle h-[18px] w-[18px]" aria-hidden="true" />
          <text>换一组</text>
        </view>
        <view v-else class="h-[44px]" />
        <view v-if="overviewReady || fanWaiting" class="relative h-[32px] min-w-[92px] flex items-center justify-end">
          <view
            v-if="!overviewReady || overviewHandoff"
            class="learning-wait pointer-events-none absolute right-0 top-[11px] h-[10px] w-[92px] rounded-[6px] bg-ctxa-surface-strong"
            :class="{ 'learning-wait--done': overviewReady }"
            aria-hidden="true"
          />
          <view
            v-if="overviewReady"
            class="learning-completion h-[32px] inline-flex items-center gap-[3px] whitespace-nowrap text-[13px] text-ctxa-ink-secondary tracking-[0.01em]"
            :class="{ 'learning-content--reveal': overviewHandoff }"
            role="text"
            :aria-label="`${currentWordbook?.title ?? '当前词本'} 完整学完 ${completedWordCount} / ${vocabularyTotal}`"
          >
            <text class="leading-[1]" aria-hidden="true">
              完整学完
            </text>
            <view class="learning-completion__number min-w-[1ch] overflow-hidden" aria-hidden="true">
              <text
                :key="displayedCompletedWordCount"
                class="learning-completion__number-value block text-center text-ctxa-accent-strong font-800 leading-[1] tabular-nums"
                :class="{ 'learning-completion__number-value--counting': completedCountAnimating }"
              >
                {{ displayedCompletedWordCount }}
              </text>
            </view>
            <text class="leading-[1] tabular-nums" aria-hidden="true">
              / {{ vocabularyTotal }}
            </text>
          </view>
        </view>
        <view v-else-if="!learningPlaceholderDrawn" class="h-[32px] inline-flex items-center gap-[6px] text-[13px] text-ctxa-ink-tertiary">
          <text>完整学完 — / —</text>
        </view>
      </view>

      <!-- The wordbook's name fills the room above the cards. -->
      <view class="learning-title relative mb-[18px] min-h-0 flex-1 ctxa-motion-layer ctxa-stagger-1">
        <view
          v-if="(fanWaiting && !overviewReady) || (overviewReady && overviewHandoff)"
          class="learning-wait pointer-events-none absolute bottom-0 left-0 right-0 top-0 flex flex-col items-center justify-center pb-[15px]"
          :class="{ 'learning-wait--done': overviewReady }"
          aria-hidden="true"
        >
          <view class="mt-[4px] h-[10px] w-[104px] rounded-[6px] bg-ctxa-surface-strong" />
          <view class="mt-[19px] h-[28px] w-[82%] rounded-[9px] bg-ctxa-surface-strong" />
          <view class="mt-[14px] h-[28px] w-[72%] rounded-[9px] bg-ctxa-surface-strong" />
        </view>
        <CtxaWordbookTitle
          v-if="overviewReady && wordbookName"
          ref="wordbookTitle"
          :class="{ 'learning-content--reveal': overviewHandoff }"
          :caption="wordbookCaption"
          :name="wordbookName"
          :compact="drawerCompact"
        />
      </view>

      <view class="learning-fan relative flex-none ctxa-motion-layer ctxa-stagger-2" :style="{ height: `${fanHeight}px` }">
        <view class="learning-fan__lift absolute bottom-0 left-[-16px] right-[-16px] top-0" :style="fanLiftStyle">
          <view
            v-if="fanRendered"
            class="learning-fan__cards absolute bottom-0 left-0 right-0 top-0"
            :class="{ 'learning-fan__cards--gone pointer-events-none': !currentWord && !fanWaiting }"
            :role="fanWaiting ? 'status' : undefined"
            :aria-busy="fanWaiting ? 'true' : undefined"
            :aria-label="fanWaiting ? '正在准备学习内容' : undefined"
          >
            <CtxaWordFan
              ref="fan"
              :cards="fanCards"
              :width="fanWidth"
              :height="fanHeight"
              :group-key="groupKey"
              :direction="fanDirection"
              :opened-index="openedFanIndex"
              :instant="detailRendered"
              :compact-scale="drawerCompact ? DRAWER_CARD_SCALE : null"
              :reduced-motion="reducedMotion"
              :still="!currentWord && !fanWaiting"
              @swipe="changeGroup"
              @open="openWord"
            />
          </view>
          <view
            v-else-if="learningViewState === 'login'"
            class="absolute bottom-[10px] left-[16px] right-[16px] top-[10px] flex flex-col items-center justify-center overflow-hidden border border-ctxa-line rounded-ctxa-md border-solid bg-ctxa-surface px-ctxa-6 text-center shadow-ctxa-card"
            :class="{ 'learning-content--reveal': learningHandoff }"
            aria-live="polite"
          >
            <text class="block text-[19px] text-ctxa-ink font-700 leading-[1.4]">
              学习内容
            </text>
            <text class="mt-ctxa-2 block max-w-[280px] text-[16px] text-ctxa-ink-secondary leading-[1.65]">
              登录后可查看并开始学习。
            </text>
            <view class="mt-ctxa-5 max-w-[240px] w-full">
              <CtxaButton @click="openLogin">
                登录
              </CtxaButton>
            </view>
          </view>
        </view>
      </view>

      <!-- Empty or failed: there is no wordbook title to show, so the drawing and its copy take the title
           area and the fan together (between the top bar and the hint row). -->
      <view
        v-if="learningPlaceholderDrawn"
        class="absolute bottom-[calc(26px+var(--ctxa-space-2))] left-[16px] right-[16px] top-[48px] flex flex-col items-center justify-center text-center ctxa-motion-layer ctxa-stagger-1"
        :class="{ 'learning-content--reveal': learningHandoff }"
        aria-live="polite"
      >
        <CtxaEmptyIllustration shape="fan" :mark="learningViewState === 'error' ? 'offline' : 'none'" :width="placeholderDrawingWidth" />
        <text class="mt-ctxa-3 block text-[19px] text-ctxa-ink font-700 leading-[1.35]">
          {{ learningViewState === 'error' ? '学习内容暂时未能加载' : learningViewState === 'choose' ? '还没有选择词本' : '词本还在准备中' }}
        </text>
        <text v-if="learningViewState === 'empty'" class="mt-ctxa-2 block text-[16px] text-ctxa-ink-secondary leading-[1.55]">
          上架后会出现在这里
        </text>
        <view v-else-if="learningViewState === 'choose'" class="mt-ctxa-4 w-[240px]">
          <CtxaButton @click="openWordbookChoice">
            选择词本
          </CtxaButton>
        </view>
        <view v-else class="mt-ctxa-4 w-[240px]">
          <CtxaButton variant="secondary" @click="syncActiveWordbook(true)">
            重新加载
          </CtxaButton>
        </view>
      </view>

      <view class="learning-hint h-[26px] flex flex-none items-center justify-center ctxa-motion-layer ctxa-stagger-3">
        <view class="learning-hint__lift" :style="hintLiftStyle">
          <text v-if="currentWord" class="text-[12px] text-ctxa-ink-tertiary tracking-[0.02em]" :class="{ 'learning-content--reveal': learningHandoff }">
            {{ unlockCard ? `试学中 · 前 ${unlockCard.trialWordCount} 个词可以免费学习` : '「 轻触卡片展开 · 左右滑换一组 」' }}
          </text>
        </view>
      </view>
    </view>

    <CtxaProgressDrawer
      :open="drawerShown && !detailRendered"
      :height="drawerLayout?.height ?? 320"
      :sections="drawerSections"
      :loading="drawerLoading"
      :failed="drawerFailed"
      :now="drawerNow"
      @select="continueEntry"
      @retry="loadDrawerEntries"
    />

    <CtxaWordDetail
      :open="detailOpen"
      :frame="detailFrame"
      :has-neighbours="words.length > 1"
      :reduced-motion="reducedMotion"
      :nudge-key="detailNudge"
      @close="closeWord"
      @step="stepDetail"
      @closed="onDetailClosed"
    >
      <template #current>
        <CtxaWordDetailCard
          v-if="currentWord"
          :track="currentWord"
          :saved="saved"
          :saving-bookmark="savingBookmark"
          :priority="currentPriorityLevel"
          live
          :audio="audioState"
          :like="likeState"
          @save="toggleSaved"
          @collapse="closeWord"
          @priority="priorityHelpOpen = true"
          @related="relatedSheetOpen = true"
          @play="audio.play"
          @like="readingLike.toggle()"
        />
      </template>
      <template #action>
        <CtxaButton v-if="currentWord" disabled-appearance="stable" :disabled="entryLoading" @click="startExam">
          <view class="flex items-center justify-center gap-[6px]">
            <text>{{ entryDisplayLabel }}</text>
            <view v-if="!entryLoading" class="i-hugeicons-arrow-right-02" aria-hidden="true" />
          </view>
        </CtxaButton>
      </template>
      <template #prev>
        <CtxaWordDetailCard
          v-if="previousWord"
          :track="previousWord"
          :saved="bookmarkedWords.has(previousWord.word)"
          :priority="getTrackLearningPriority(previousWord, currentWordbook?.exam) ?? null"
          :like="previewLike(previousWord)"
          :live="false"
        />
      </template>
      <template #next>
        <CtxaWordDetailCard
          v-if="nextWord"
          :track="nextWord"
          :saved="bookmarkedWords.has(nextWord.word)"
          :priority="getTrackLearningPriority(nextWord, currentWordbook?.exam) ?? null"
          :like="previewLike(nextWord)"
          :live="false"
        />
      </template>
      <template #prev2>
        <CtxaWordDetailCard
          v-if="previousWord2"
          :track="previousWord2"
          :saved="bookmarkedWords.has(previousWord2.word)"
          :priority="getTrackLearningPriority(previousWord2, currentWordbook?.exam) ?? null"
          :like="previewLike(previousWord2)"
          :live="false"
        />
      </template>
      <template #next2>
        <CtxaWordDetailCard
          v-if="nextWord2"
          :track="nextWord2"
          :saved="bookmarkedWords.has(nextWord2.word)"
          :priority="getTrackLearningPriority(nextWord2, currentWordbook?.exam) ?? null"
          :like="previewLike(nextWord2)"
          :live="false"
        />
      </template>
    </CtxaWordDetail>

    <CtxaBottomSheet
      :open="priorityHelpOpen"
      :title="learningPrioritySheetTitle"
      :subtitle="learningPrioritySheetSubtitle"
      @close="priorityHelpOpen = false"
    >
      <view class="mb-ctxa-2 mt-ctxa-1">
        <view
          v-for="level in learningPriorityLevels"
          :key="level"
          class="min-h-[44px] flex items-center gap-ctxa-3"
        >
          <view
            class="priority-meter w-[42px] flex flex-none items-center gap-[3px]"
            :class="`priority-meter--${level}`"
            aria-hidden="true"
          >
            <view
              v-for="segment in 3"
              :key="`${level}-${segment}`"
              class="priority-meter__segment h-[4px] w-[12px] rounded-ctxa-round bg-ctxa-line-strong"
              :class="{ 'priority-meter__segment--active': segment <= learningPriorityMeta[level].activeSegments }"
              :style="{ '--priority-segment': segment }"
            />
          </view>
          <text class="text-[15px] text-ctxa-ink font-700">
            {{ learningPriorityMeta[level].label }}
          </text>
          <text class="ml-auto text-right text-[13px] text-ctxa-ink-secondary">
            {{ learningPriorityMeta[level].description }}
          </text>
        </view>
      </view>
    </CtxaBottomSheet>
    <CtxaRelatedVocabularySheet
      v-if="currentWord"
      :open="relatedSheetOpen && relatedVocabulary.length > 0"
      :word="currentWord.word"
      :items="relatedVocabulary"
      @close="relatedSheetOpen = false"
    />
  </CtxaAppShell>
</template>

<style scoped>
/* Inner opacity handoff never replaces the page-motion or fan transform layers. */
.learning-content--reveal {
  animation: learning-content-reveal 200ms ease both;
}

@keyframes learning-content-reveal {
  from { opacity: 0; }
  to { opacity: 1; }
}

.learning-wait {
  transition: opacity 120ms ease;
}

.learning-wait--done,
.learning-fan__cards--gone {
  opacity: 0;
}

.learning-shuffle,
.learning-fan__cards {
  transition: opacity 200ms ease;
}

.learning-fan__lift,
.learning-hint__lift {
  /* Moves with the drawer: 320ms, like CtxaBottomSheet. */
  transition: transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.learning-shuffle--pressed {
  opacity: 0.6;
}

.learning-completion__number-value--counting {
  animation: learning-count-tick 96ms var(--ctxa-ease) both;
}

@keyframes learning-count-tick {
  from {
    opacity: 0.32;
    transform: translate3d(0, 3px, 0);
  }
}

.priority-meter__segment--active {
  transform-origin: left center;
  animation: priority-segment-enter 420ms var(--ctxa-ease) both;
  animation-delay: calc((var(--priority-segment) - 1) * 70ms);
}

.priority-meter--low .priority-meter__segment--active {
  background: var(--ctxa-ink-tertiary);
}

.priority-meter--medium .priority-meter__segment--active {
  background: var(--ctxa-accent);
}

.priority-meter--high .priority-meter__segment--active {
  background: var(--ctxa-accent-strong);
}

@keyframes priority-segment-enter {
  from {
    opacity: 0.28;
    transform: scaleX(0.2);
  }
}

@media (prefers-reduced-motion: reduce) {
  .learning-fan__lift,
  .learning-hint__lift {
    transition: none;
  }

  .learning-content--reveal,
  .priority-meter__segment--active {
    animation: none;
  }

  .learning-wait,
  .learning-shuffle,
  .learning-fan__cards {
    transition: none;
  }
}
</style>
