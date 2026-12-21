<script setup lang="ts">
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { usePageEntranceMotion } from '@/composables/usePageEntranceMotion'
import { useLearningData } from '@/data/learning'
import { getAccountOperationMessage } from '@/domain/account'
import { isTrialOnly, wordbookAccessBadge } from '@/domain/wordbook-access'
import {
  getWordbookDefinition,
} from '@/domain/wordbooks'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { openWordbookUnlock, WORDBOOK_UNLOCK_ACTION } from '@/services/wordbook-unlock'
import { useAccountStore } from '@/stores/account'

definePage({ layout: false })

const pageCanvasStyle = usePageCanvas()

type WordbookPageStatus = 'ready' | 'loading' | 'error' | 'empty'

type DeckDirection = 1 | -1

interface DeckTouchPoint {
  clientX?: number
  clientY?: number
  pageX?: number
  pageY?: number
}

interface DeckTouchEvent {
  touches?: DeckTouchPoint[]
  changedTouches?: DeckTouchPoint[]
}

// Keep in sync with the split and settle transitions in the scoped styles. The swap waits a
// little past the split so a late native render still has both covers apart when depth changes.
const DECK_SPLIT_MS = 300
const DECK_SWAP_BUFFER_MS = 80
const DECK_SETTLE_MS = 600
const DECK_HOLD_MS = 2000
const DECK_SWIPE_DISTANCE = 36

const learning = useLearningData()
const account = useAccountStore()
const loginRequired = computed(() => !account.isAuthenticated.value)
const learningSnapshot = useLearningSnapshot(learning)
const wordbooks = computed(() => learningSnapshot.value.wordbooks)
const pageStatus = ref<WordbookPageStatus>('loading')
const activeWordbookId = computed(() => learningSnapshot.value.activeWordbookId)
const selectedIndex = ref(Math.max(0, wordbooks.value.findIndex(wordbook => wordbook.id === activeWordbookId.value)))
const saving = ref(false)
const hasReturnRoute = ref(false)
// A challenge's 去学习 opens this page on the question's wordbook (Client ADR 0044 §5).
let requestedWordbookId: string | null = null
const firstRunEntry = ref(false)
let generation = 0
let deckTimer: ReturnType<typeof setTimeout> | undefined
let deckCollapseTimer: ReturnType<typeof setTimeout> | undefined
let requestedMode: WordbookPageStatus | null = null

const selectedWordbook = computed(() => (
  wordbooks.value[selectedIndex.value]
  ?? wordbooks.value[0]
  ?? getWordbookDefinition(activeWordbookId.value)
))
const selectedDescription = computed(() => selectedWordbook.value.description.trim())
// Client ADR 0045: the picker is where a wordbook shows its learning purpose and content theme.
const selectedWordbookScope = computed(() => (
  [selectedWordbook.value.purposeName, selectedWordbook.value.themeName].filter(Boolean).join(' · ')
))
const actionLabel = computed(() => {
  if (selectedWordbook.value.availability === 'revoked')
    return '这本词本已停用'
  // A paid wordbook without an entitlement starts as a trial (Client ADR 0043 §2).
  const start = wordbookAccessBadge(selectedWordbook.value)?.kind === 'trial' ? '开始试学' : '开始学习'
  if (!activeWordbookId.value)
    return `选择${selectedWordbook.value.title} · ${start}`
  if (activeWordbookId.value !== selectedWordbook.value.id)
    return `切换到${selectedWordbook.value.title} · ${selectedWordbook.value.hasLearningRecord ? '继续学习' : start}`
  return selectedWordbook.value.hasLearningRecord ? '继续学习' : start
})
const actionAriaLabel = computed(() => {
  const spokenLabel = actionLabel.value.replace(' · ', '，')
  return spokenLabel.includes(selectedWordbook.value.title)
    ? spokenLabel
    : `${spokenLabel}${selectedWordbook.value.title}`
})
const activeWordbookStatusLabel = computed(() => {
  if (!activeWordbookId.value)
    return '选择你的词本'
  const active = wordbooks.value.find(item => item.id === activeWordbookId.value)
  return `正在学习 · ${active?.title ?? '当前词本'}`
})

const { motionAllowed, pageEntering } = usePageEntranceMotion()
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

const displayedCompletedWordCount = ref(0)
const completedCountAnimating = ref(false)
let countupTimer: ReturnType<typeof setTimeout> | undefined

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

onLoad((query) => {
  // The first wordbook choice (entry=first-run) follows onboarding. Choosing leads straight into
  // learning, and going back is allowed: the learning page offers the choice again.
  firstRunEntry.value = query?.entry === 'first-run'
  hasReturnRoute.value = firstRunEntry.value || query?.from === 'profile' || query?.from === 'challenge' || query?.from === 'learn'
  requestedWordbookId = typeof query?.wordbook === 'string' ? decodeURIComponent(query.wordbook) : null
  const mode = query?.mode
  if (mode === 'loading' || mode === 'error' || mode === 'empty')
    requestedMode = mode

  void loadWordbooks()
})

onUnmounted(() => {
  generation++
  if (countupTimer)
    clearTimeout(countupTimer)
  if (deckTimer)
    clearTimeout(deckTimer)
  if (deckCollapseTimer)
    clearTimeout(deckCollapseTimer)
})

watch(pageStatus, (status) => {
  if (status === 'ready')
    animateCompletedCount(selectedWordbook.value.completedWordCount, 150, 0)
})
watch(selectedIndex, () => {
  if (pageStatus.value === 'ready')
    animateCompletedCount(selectedWordbook.value.completedWordCount)
})
// The deck draws its order from deckFront, which trails selectedIndex by the split beat so both
// covers part before they trade depth; the text below follows selectedIndex at once.
const deckFront = ref(selectedIndex.value)
const deckShuffle = ref<{ from: number, to: number, direction: DeckDirection } | null>(null)
// Other covers show behind the preview on entry; after a switch they tuck back behind it.
const deckExpanded = ref(true)
let deckTouchStart: { x: number, y: number } | undefined
let ignoreCoverTapUntil = 0

function deckDepth(index: number, front: number) {
  const count = wordbooks.value.length
  return count ? (index - front + count) % count : 0
}

function coverClass(index: number) {
  const slot = `wordbook-cover--slot-${Math.min(deckDepth(index, deckFront.value), 3)}`
  const shuffle = deckShuffle.value
  if (!shuffle)
    return [slot]
  // Covers not taking part step back under the split pair, so none shows larger than those two.
  if (index !== shuffle.from && index !== shuffle.to)
    return [slot, 'wordbook-cover--bystander']
  const left = (index === shuffle.from) === (shuffle.direction === 1)
  return [slot, left ? 'wordbook-cover--split-left' : 'wordbook-cover--split-right']
}

function coverZIndex(index: number) {
  const count = wordbooks.value.length
  const shuffle = deckShuffle.value
  if (shuffle && index === shuffle.from)
    return count + 1
  if (shuffle && index === shuffle.to)
    return count
  if (shuffle)
    return 0
  return count - deckDepth(index, deckFront.value)
}

function stopDeckShuffle() {
  if (deckTimer)
    clearTimeout(deckTimer)
  deckTimer = undefined
  deckShuffle.value = null
}

function shuffleTo(index: number, direction: DeckDirection) {
  if (index === selectedIndex.value || index < 0 || index >= wordbooks.value.length || deckShuffle.value)
    return

  if (deckCollapseTimer)
    clearTimeout(deckCollapseTimer)
  deckCollapseTimer = undefined

  if (!motionAllowed) {
    deckExpanded.value = false
    selectedIndex.value = index
    return
  }

  deckShuffle.value = { from: deckFront.value, to: index, direction }
  selectedIndex.value = index
  deckTimer = setTimeout(() => {
    deckTimer = undefined
    deckFront.value = index
    deckShuffle.value = null
    deckExpanded.value = true
    scheduleDeckCollapse(DECK_SETTLE_MS + DECK_HOLD_MS)
  }, DECK_SPLIT_MS + DECK_SWAP_BUFFER_MS)
}

// Any selection that did not start a shuffle (refresh, account change) lands without one.
watch(selectedIndex, (index) => {
  if (deckShuffle.value?.to === index)
    return
  stopDeckShuffle()
  deckFront.value = index
}, { flush: 'sync' })

function selectWordbook(index: number) {
  const depth = deckDepth(index, selectedIndex.value)
  shuffleTo(index, depth * 2 <= wordbooks.value.length ? 1 : -1)
}

function stepWordbook(direction: DeckDirection) {
  const count = wordbooks.value.length
  if (count > 1)
    shuffleTo((selectedIndex.value + direction + count) % count, direction)
}

function scheduleDeckCollapse(delay: number) {
  if (deckCollapseTimer)
    clearTimeout(deckCollapseTimer)
  deckCollapseTimer = setTimeout(() => {
    deckCollapseTimer = undefined
    deckExpanded.value = false
  }, delay)
}

// Switching is a swipe (or a page mark). Tapping the single resting cover only fans the deck out
// again, then it tucks back after the same hold as a switch.
function handleCoverTap() {
  if (Date.now() < ignoreCoverTapUntil || deckShuffle.value || deckExpanded.value)
    return
  deckExpanded.value = true
  scheduleDeckCollapse(DECK_SETTLE_MS + DECK_HOLD_MS)
}

function getDeckTouchPoint(event: DeckTouchEvent) {
  const point = event.changedTouches?.[0] ?? event.touches?.[0]
  const x = point?.clientX ?? point?.pageX
  const y = point?.clientY ?? point?.pageY
  return x === undefined || y === undefined ? undefined : { x, y }
}

function handleDeckTouchStart(event: DeckTouchEvent) {
  deckTouchStart = getDeckTouchPoint(event)
}

function handleDeckTouchEnd(event: DeckTouchEvent) {
  const start = deckTouchStart
  const end = getDeckTouchPoint(event)
  deckTouchStart = undefined
  if (!start || !end)
    return

  const deltaX = end.x - start.x
  if (Math.abs(deltaX) < DECK_SWIPE_DISTANCE || Math.abs(deltaX) <= Math.abs(end.y - start.y))
    return

  ignoreCoverTapUntil = Date.now() + 320
  stepWordbook(deltaX < 0 ? 1 : -1)
}

function handleDeckTouchCancel() {
  deckTouchStart = undefined
}

let shownOnce = false
onShow(() => {
  if (shownOnce)
    void loadWordbooks()
  shownOnce = true
})

let pending: Promise<void> | undefined
watch(() => [account.currentAccount.value?.id, loginRequired.value], () => {
  generation++
  pending = undefined
  pageStatus.value = 'loading'
  selectedIndex.value = 0
  deckExpanded.value = true
  if (!loginRequired.value)
    void loadWordbooks()
}, { flush: 'sync' })

// The first wordbook choice has nothing to offer when none is published: the learning root takes over
// (it shows the same "still being prepared" state with the tab bar), instead of a page with no way out.
let leavingFirstRun = false
watch(pageStatus, (status) => {
  if (!firstRunEntry.value || requestedMode || status !== 'empty' || leavingFirstRun)
    return
  leavingFirstRun = true
  uni.reLaunch({ url: '/pages/index', fail: () => leavingFirstRun = false })
})

function retry() {
  requestedMode = null
  void loadWordbooks(true)
}

function loadWordbooks(force = false) {
  if (pending)
    return pending
  const version = generation
  const preferredId = learningSnapshot.value.wordbooksReady ? selectedWordbook.value.id : null
  pageStatus.value = requestedMode ?? (learningSnapshot.value.wordbooksReady ? (wordbooks.value.length ? 'ready' : 'empty') : 'loading')
  const task = (async () => {
    try {
      await bootstrapApplication({ force })
      if (version !== generation || loginRequired.value)
        return
      await learning.loadWordbooks()
      if (version !== generation)
        return
      const wanted = requestedWordbookId ?? preferredId ?? activeWordbookId.value
      requestedWordbookId = null
      selectedIndex.value = Math.max(0, wordbooks.value.findIndex(wordbook => wordbook.id === wanted))
      const wasReady = pageStatus.value === 'ready'
      pageStatus.value = requestedMode ?? (wordbooks.value.length ? 'ready' : 'empty')
      if (wasReady && pageStatus.value === 'ready')
        animateCompletedCount(selectedWordbook.value.completedWordCount)
    }
    catch {
      if (version === generation && !learningSnapshot.value.wordbooksReady)
        pageStatus.value = 'error'
    }
    finally {
      if (version === generation)
        pending = undefined
    }
  })()
  pending = task
  return task
}

async function confirmWordbook() {
  if (saving.value || selectedWordbook.value.availability === 'revoked')
    return

  saving.value = true
  try {
    learningSnapshot.value = await learning.setActiveWordbook(selectedWordbook.value.id)
    uni.reLaunch({ url: '/pages/index' })
  }
  catch (error) {
    saving.value = false
    showToast(getAccountOperationMessage(error, '词本切换未完成，请稍后重试。'), 'error')
  }
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell header :back="loginRequired || activeWordbookId !== null || hasReturnRoute" :header-scrolled="headerScrolled">
    <view
      class="min-h-0 flex flex-1 flex-col px-ctxa-4 pb-[calc(var(--ctxa-space-4)+env(safe-area-inset-bottom))]"
      data-page-motion
      :data-animation-controller="pageEntering ? 'true' : 'false'"
    >
      <view
        class="flex-none px-ctxa-1 pt-ctxa-2"
        data-animate
        style="--stagger: 0"
      >
        <template v-if="!loginRequired && pageStatus === 'loading'">
          <view class="min-h-[44px] flex items-center gap-ctxa-3">
            <view class="wordbook-skeleton h-[7px] w-[7px] flex-none rounded-ctxa-round" />
            <view class="wordbook-skeleton h-[27px] w-[198px] rounded-ctxa-sm" />
          </view>
          <view class="wordbook-skeleton mt-ctxa-2 h-[22px] w-[286px] rounded-ctxa-sm" />
        </template>
        <template v-else-if="loginRequired || pageStatus === 'error' || pageStatus === 'empty'">
          <view class="flex items-center justify-between gap-ctxa-5">
            <view
              class="min-h-[44px] min-w-0 flex items-center gap-ctxa-3"
              role="heading"
              aria-level="1"
            >
              <view class="h-[7px] w-[7px] flex-none rounded-ctxa-round bg-ctxa-line-strong" aria-hidden="true" />
              <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] text-ctxa-ink font-700 leading-[1.35] tracking-[-0.02em]">
                {{ loginRequired ? '词库' : '选择你的词本' }}
              </text>
            </view>
            <view v-if="loginRequired" class="flex flex-none items-baseline justify-center gap-ctxa-1 text-ctxa-ink-tertiary" aria-hidden="true">
              <text class="text-[23px] text-ctxa-ink font-700 leading-none tabular-nums">
                —
              </text>
              <text class="text-[13px]">
                / —
              </text>
            </view>
          </view>
          <text v-if="loginRequired" class="mt-ctxa-2 block max-w-[330px] text-[16px] text-ctxa-ink-secondary leading-[1.55]">
            登录后可选择学习词本。
          </text>
        </template>
        <template v-else>
          <view class="ctxa-content-reveal">
            <view class="flex items-center justify-between gap-ctxa-5">
              <view
                class="min-h-[44px] min-w-0 flex items-center gap-ctxa-3"
                role="heading"
                aria-level="1"
              >
                <view
                  class="h-[7px] w-[7px] flex-none rounded-ctxa-round"
                  :class="activeWordbookId
                    ? 'bg-ctxa-brand-secondary'
                    : 'bg-ctxa-line-strong'"
                  aria-hidden="true"
                />
                <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] text-ctxa-ink font-700 leading-[1.35] tracking-[-0.02em]">
                  {{ activeWordbookStatusLabel }}
                </text>
              </view>
              <view class="flex flex-none items-baseline justify-center gap-ctxa-1 text-ctxa-ink-tertiary" aria-hidden="true">
                <text class="text-[23px] text-ctxa-ink font-700 leading-none tabular-nums">
                  0{{ selectedIndex + 1 }}
                </text>
                <text class="text-[13px]">
                  / {{ String(wordbooks.length).padStart(2, '0') }}
                </text>
              </view>
            </view>
            <text class="mt-ctxa-2 block max-w-[330px] text-[16px] text-ctxa-ink-secondary leading-[1.55]">
              随时可以切换词本，分别保留你的学习进度
            </text>
          </view>
        </template>
      </view>
      <view
        class="wordbook-carousel-stage relative min-h-[260px] flex flex-1"
        data-animate
        style="--stagger: 1"
      >
        <template v-if="!loginRequired && pageStatus === 'loading'">
          <view class="wordbook-cover-viewport absolute inset-x-0 inset-y-ctxa-3 flex items-center justify-center overflow-hidden">
            <view class="wordbook-cover-fit">
              <view class="wordbook-skeleton wordbook-cover-placeholder h-full w-full" />
            </view>
          </view>
        </template>
        <template v-else-if="!loginRequired && (pageStatus === 'error' || pageStatus === 'empty')">
          <view class="absolute inset-x-0 inset-y-ctxa-3 flex items-center justify-center">
            <CtxaEmptyIllustration shape="shelf" :mark="pageStatus === 'error' ? 'offline' : 'none'" :width="222" />
          </view>
        </template>
        <template v-else-if="loginRequired">
          <view class="wordbook-cover-viewport absolute inset-x-0 inset-y-ctxa-3 flex items-center justify-center overflow-hidden">
            <view class="wordbook-cover-fit">
              <view class="wordbook-empty-cover h-full w-full flex flex-col items-center justify-center rounded-ctxa-lg bg-ctxa-surface px-ctxa-5 text-center">
                <view class="h-ctxa-12 w-ctxa-12 flex items-center justify-center rounded-ctxa-md bg-ctxa-surface-muted text-[23px] text-ctxa-ink-secondary" aria-hidden="true">
                  <view class="i-hugeicons-catalogue" />
                </view>
              </view>
            </view>
          </view>
        </template>
        <template v-else>
          <view
            class="wordbook-cover-viewport wordbook-deck absolute flex items-center justify-center"
            :class="{ 'wordbook-deck--collapsed': !deckExpanded }"
            @touchstart="handleDeckTouchStart"
            @touchend="handleDeckTouchEnd"
            @touchcancel="handleDeckTouchCancel"
          >
            <view class="wordbook-cover-fit">
              <view
                v-for="(wordbook, index) in wordbooks"
                :key="wordbook.id"
                class="wordbook-cover cursor-pointer"
                :class="coverClass(index)"
                :style="{ zIndex: coverZIndex(index) }"
                role="button"
                tabindex="0"
                :aria-label="`${wordbook.title}，完整学完 ${wordbook.completedWordCount} / ${wordbook.vocabularyTotal}`"
                :aria-current="activeWordbookId === wordbook.id ? 'true' : undefined"
                @tap="handleCoverTap"
              >
                <view class="wordbook-cover__media absolute inset-0 rounded-[inherit]">
                  <CtxaResourceImage :src="wordbook.coverUrl" shimmer />
                </view>
                <!-- Top right: the printed title takes the top left. Covers are often light there, so the chip is dark. -->
                <view
                  v-if="wordbookAccessBadge(wordbook)"
                  class="wordbook-cover__access absolute right-[12px] top-[12px] flex items-center gap-[4px] rounded-[8px] px-[8px] py-[3px]"
                >
                  <view
                    class="h-[13px] w-[13px]"
                    :class="wordbookAccessBadge(wordbook)?.kind === 'trial' ? 'i-ph-lock-simple' : 'i-ph-lock-simple-open'"
                    aria-hidden="true"
                  />
                  <text class="text-[12px] font-700 leading-[1.4]">
                    {{ wordbookAccessBadge(wordbook)?.kind === 'trial' ? `试学 ${wordbook.trialWordCount ?? 0} 词` : '已解锁' }}
                  </text>
                </view>
              </view>
            </view>
          </view>
        </template>
      </view>
      <view
        class="flex-none border-t border-ctxa-line border-t-solid px-ctxa-1 pt-ctxa-3"
        aria-live="polite"
        data-animate
        style="--stagger: 2"
      >
        <template v-if="!loginRequired && pageStatus === 'loading'">
          <view class="wordbook-skeleton h-[18px] w-[136px] rounded-ctxa-sm" />
          <view class="mt-ctxa-3 min-h-[50px] flex flex-col justify-center gap-[10px]" aria-hidden="true">
            <view class="wordbook-skeleton h-[14px] w-full rounded-ctxa-sm" />
            <view class="wordbook-skeleton h-[14px] w-[74%] rounded-ctxa-sm" />
          </view>
          <view class="mt-ctxa-2 h-[44px] flex items-center gap-ctxa-4" aria-hidden="true">
            <view class="wordbook-skeleton h-[3px] w-[22px] rounded-ctxa-round" />
            <view class="wordbook-skeleton h-[3px] w-[10px] rounded-ctxa-round" />
          </view>
          <view class="wordbook-skeleton mt-ctxa-1 h-[52px] w-full rounded-ctxa-md" />
        </template>
        <template v-else-if="loginRequired || pageStatus === 'error' || pageStatus === 'empty'">
          <text class="block text-[19px] text-ctxa-ink font-700 leading-[1.35]">
            {{ loginRequired ? '当前词本' : pageStatus === 'error' ? '词库暂时无法读取' : '词本还在准备中' }}
          </text>
          <text v-if="loginRequired || pageStatus === 'empty'" class="mt-ctxa-2 block min-h-[44px] text-[16px] text-ctxa-ink-secondary leading-[1.55]">
            {{ loginRequired ? '—' : '上架后会出现在这里' }}
          </text>
          <view
            v-if="!loginRequired && pageStatus === 'error'"
            class="mt-ctxa-4"
          >
            <CtxaButton variant="secondary" @click="retry">
              重新载入
            </CtxaButton>
          </view>
        </template>
        <template v-else>
          <view class="ctxa-content-reveal">
            <view>
              <view class="flex flex-wrap items-end justify-between gap-ctxa-4">
                <view class="min-w-0">
                  <text v-if="selectedWordbookScope" class="block text-[13px] text-ctxa-ink-secondary font-700 leading-[1.4]">
                    {{ selectedWordbookScope }}
                  </text>
                </view>
                <view
                  class="flex items-baseline gap-ctxa-1 whitespace-nowrap"
                  role="text"
                  :aria-label="`${selectedWordbook.title} 完整学完 ${selectedWordbook.completedWordCount} / ${selectedWordbook.vocabularyTotal}`"
                >
                  <text class="text-[13px] text-ctxa-ink-tertiary" aria-hidden="true">
                    完整学完
                  </text>
                  <view class="min-w-[1ch] overflow-hidden" aria-hidden="true">
                    <text
                      :key="displayedCompletedWordCount"
                      class="wordbook-completion__number-value block text-[23px] text-ctxa-accent-strong font-800 leading-none tabular-nums"
                      :class="{ 'wordbook-completion__number-value--counting': completedCountAnimating }"
                    >
                      {{ displayedCompletedWordCount }}
                    </text>
                  </view>
                  <text class="text-[13px] text-ctxa-ink-tertiary" aria-hidden="true">
                    / {{ selectedWordbook.vocabularyTotal }}
                  </text>
                </view>
              </view>

              <text
                v-if="selectedDescription"
                class="mb-ctxa-1 mt-ctxa-3 block min-h-[50px] break-words text-[16px] text-ctxa-ink-secondary leading-[1.55]"
              >
                {{ selectedDescription }}
              </text>

              <view class="mt-ctxa-2 min-h-[44px] flex items-center justify-between gap-ctxa-3">
                <view class="min-w-0 flex items-center" aria-label="词本分页">
                  <view
                    v-for="(wordbook, index) in wordbooks"
                    :key="wordbook.id"
                    class="wordbook-page-hitarea h-[44px] w-[44px] flex cursor-pointer items-center justify-start"
                    role="button"
                    tabindex="0"
                    :aria-label="`查看${wordbook.title}`"
                    :aria-pressed="selectedIndex === index"
                    @tap="selectWordbook(index)"
                  >
                    <view
                      class="wordbook-page-mark h-[3px] rounded-ctxa-round transition-[width,background-color,transform] duration-300"
                      :class="selectedIndex === index ? 'w-[22px] bg-ctxa-accent' : 'w-[10px] bg-ctxa-line-strong'"
                    />
                  </view>
                </view>
                <!-- A trial-only wordbook leads to its purchase page, like every other lock prompt (ADR 0043 §2). -->
                <view
                  v-if="isTrialOnly(selectedWordbook)"
                  class="wordbook-unlock-link min-h-[44px] flex flex-none cursor-pointer items-center gap-[4px] text-[14px] text-ctxa-accent-strong font-700"
                  role="link"
                  tabindex="0"
                  :aria-label="`${WORDBOOK_UNLOCK_ACTION}，${selectedWordbook.title}`"
                  hover-class="wordbook-unlock-link--pressed"
                  @tap="openWordbookUnlock(selectedWordbook.id)"
                >
                  <view class="i-ph-lock-simple h-[15px] w-[15px]" aria-hidden="true" />
                  <text>{{ WORDBOOK_UNLOCK_ACTION }}</text>
                </view>
              </view>

              <CtxaButton
                class="mt-ctxa-1"
                :loading="saving"
                :disabled="selectedWordbook.availability === 'revoked'"
                :aria-label="actionAriaLabel"
                @click="confirmWordbook"
              >
                <view class="flex items-center justify-center gap-ctxa-2">
                  <text class="block leading-[1.4]">
                    {{ actionLabel }}
                  </text>
                  <view class="h-[16px] w-[16px] flex flex-none items-center justify-center text-[16px] leading-none -translate-y-px" aria-hidden="true" />
                </view>
              </CtxaButton>
            </view>
          </view>
        </template>
      </view>
    </view>
  </CtxaAppShell>
</template>

<style scoped>
.wordbook-unlock-link--pressed {
  opacity: 0.6;
}

.wordbook-cover__access {
  background: rgba(16, 14, 30, 0.62);
  color: #fff;
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
}

/* Reaches the screen edges so fanned covers are clipped there, while the padding keeps the
   cover box identical to the loading and empty stages. */
.wordbook-deck {
  top: var(--ctxa-space-3);
  right: calc(-1 * var(--ctxa-space-4));
  bottom: var(--ctxa-space-3);
  left: calc(-1 * var(--ctxa-space-4));
  box-sizing: border-box;
  padding: 0 var(--ctxa-space-4);
  overflow: hidden;
}

/* The stage height sets the cover size, leaving room above and below so nothing is clipped. */
.wordbook-cover-fit {
  position: relative;
  width: 258px;
  height: calc(100% - 2 * var(--ctxa-space-3));
  max-height: 368px;
  flex: none;
}

@supports (aspect-ratio: 1) {
  .wordbook-cover-fit {
    width: auto;
    aspect-ratio: 7 / 10;
  }
}

/* Hardcover: square spine corners, rounded fore-edge corners. */
.wordbook-cover-fit {
  --wordbook-book-radius: 4px 12px 12px 4px;
  --wordbook-page: #fbf8f0;
  --wordbook-page-line: #e4ddcf;
}

.wordbook-cover-placeholder {
  border-radius: var(--wordbook-book-radius);
}

/*
 * Stacked deck: every pose keeps one transform function list so the browser interpolates each
 * function. A cover takes its slot pose unless a split pose is set for the first shuffle beat.
 */
.wordbook-cover {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border-radius: var(--wordbook-book-radius);
  outline: none;
  background: var(--ctxa-surface);
  opacity: var(--wordbook-deck-opacity, 1);
  transform: perspective(900px) var(--wordbook-deck-split, var(--wordbook-deck-slot));
  transform-origin: center;
  transition: transform 600ms cubic-bezier(0.22, 1.18, 0.36, 1), opacity 240ms ease;
}

/* Page block showing below and to the right of the board, as on a closed hardcover. */
.wordbook-cover::before {
  content: '';
  position: absolute;
  top: 4px;
  right: -5px;
  bottom: -5px;
  left: 6px;
  z-index: -1;
  border-radius: var(--wordbook-book-radius);
  background: repeating-linear-gradient(0deg, var(--wordbook-page-line) 0 1px, var(--wordbook-page) 1px 3px);
  box-shadow: 0 10px 20px -12px rgba(36, 41, 46, 0.42);
}

/* Hinge crease along the spine. */
.wordbook-cover::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  width: 9%;
  border-radius: 4px 0 0 4px;
  background: linear-gradient(
    90deg,
    rgba(0, 0, 0, 0.22),
    rgba(0, 0, 0, 0.08) 55%,
    rgba(255, 255, 255, 0.22) 78%,
    rgba(0, 0, 0, 0.12) 88%,
    transparent
  );
  pointer-events: none;
}

/* Expanded: the preview sits slightly back so the covers behind it show a level, opaque edge. */
.wordbook-cover--slot-0 {
  --wordbook-deck-slot: translate3d(0, 0, 0) rotateY(0deg) rotate(0deg) scale(0.84);
  --wordbook-deck-opacity: 1;
}

.wordbook-cover--slot-1 {
  --wordbook-deck-slot: translate3d(-24%, 0, 0) rotateY(0deg) rotate(0deg) scale(0.76);
  --wordbook-deck-opacity: 1;
}

.wordbook-cover--slot-2 {
  --wordbook-deck-slot: translate3d(-40%, 0, 0) rotateY(0deg) rotate(0deg) scale(0.68);
  --wordbook-deck-opacity: 1;
}

.wordbook-cover--slot-3 {
  --wordbook-deck-slot: translate3d(-40%, 0, 0) rotateY(0deg) rotate(0deg) scale(0.68);
  --wordbook-deck-opacity: 0;
  pointer-events: none;
}

/* Collapsed: the preview lifts to full size while every other cover slides in behind it. */
.wordbook-deck--collapsed .wordbook-cover {
  transition: transform 920ms cubic-bezier(0.22, 1, 0.36, 1), opacity 920ms ease;
}

.wordbook-deck--collapsed .wordbook-cover--slot-0 {
  --wordbook-deck-slot: translate3d(0, 0, 0) rotateY(0deg) rotate(0deg) scale(1);
}

.wordbook-deck--collapsed .wordbook-cover--slot-1,
.wordbook-deck--collapsed .wordbook-cover--slot-2,
.wordbook-deck--collapsed .wordbook-cover--slot-3 {
  --wordbook-deck-slot: translate3d(0, 0, 0) rotateY(0deg) rotate(0deg) scale(0.94);
  --wordbook-deck-opacity: 1;
}

.wordbook-deck .wordbook-cover--split-left,
.wordbook-deck .wordbook-cover--split-right {
  --wordbook-deck-opacity: 1;
  transition: transform 300ms cubic-bezier(0.4, 0, 0.7, 1), opacity 300ms linear;
}

/* Steps back to the centre in the same beat, smaller than the split pair and under both. */
.wordbook-deck .wordbook-cover--bystander {
  --wordbook-deck-split: translate3d(0, 0, 0) rotateY(0deg) rotate(0deg) scale(0.5);
  transition: transform 300ms cubic-bezier(0.4, 0, 0.7, 1), opacity 300ms linear;
}

.wordbook-cover--split-left {
  --wordbook-deck-split: translate3d(-31%, 0, 0) rotateY(14deg) rotate(0deg) scale(0.58);
}

.wordbook-cover--split-right {
  --wordbook-deck-split: translate3d(31%, 0, 0) rotateY(-14deg) rotate(0deg) scale(0.58);
}

.wordbook-empty-cover {
  border: 1px dashed var(--ctxa-line-strong);
}

.wordbook-cover__media {
  overflow: hidden;
  border-radius: inherit;
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
  -webkit-clip-path: inset(0 round 4px 12px 12px 4px);
  clip-path: inset(0 round 4px 12px 12px 4px);
  -webkit-mask-image: -webkit-radial-gradient(white, black);
  transform: translateZ(0);
}

/* #ifdef H5 */
/*
 * uni-image uses a background-image layer on H5 and keeps its native img
 * transparent. WebKit can omit that background layer inside a transformed
 * swiper, so keep the already-loaded img visible as a rendering fallback.
 */
.wordbook-cover__image :deep(img) {
  opacity: 1 !important;
  object-fit: cover;
}
/* #endif */

.wordbook-page-hitarea {
  outline: none;
}

/* #ifdef H5 */
.wordbook-cover:focus-visible {
  filter: brightness(1.08) saturate(1.04);
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 3px;
}
/* #endif */

.wordbook-page-hitarea:focus-visible .wordbook-page-mark {
  transform: scaleY(1.8);
}

.wordbook-skeleton {
  position: relative;
  overflow: hidden;
  background: var(--ctxa-surface);
}

.wordbook-skeleton::after {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  content: "";
  transform: translateX(-100%);
  animation: wordbook-shimmer 1.35s ease-in-out infinite;
}

.wordbook-completion__number-value--counting {
  animation: wordbook-count-tick 96ms var(--ctxa-ease) both;
}

@keyframes wordbook-count-tick {
  from {
    opacity: 0.32;
    transform: translate3d(0, 3px, 0);
  }
}

@keyframes wordbook-shimmer {
  to { transform: translateX(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .wordbook-deck .wordbook-cover {
    transform: perspective(900px) var(--wordbook-deck-slot);
    transition: none;
  }

  .wordbook-skeleton::after {
    animation: none;
  }

  .wordbook-completion__number-value--counting {
    animation: none;
  }
}
</style>
