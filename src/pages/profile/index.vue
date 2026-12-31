<script setup lang="ts">
import type { WordbookDetailSource } from '@/components/ctxa/WordbookDetailDialog.vue'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import type { ResumeTarget } from '@/domain/resume'
import type { WordbookWordTile } from '@/domain/wordbook-detail'
import type { WordbookId } from '@/domain/wordbooks'
import type { LearningSummarySnapshot } from '@/services/learning-summary-storage'
import type { ThemePreference } from '@/stores/preferences'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useImageResource } from '@/composables/useImageResource'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { usePageBlurTransition } from '@/composables/usePageBlurTransition'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useWechatLogin } from '@/composables/useWechatLogin'
import { wordCardEntryUrl } from '@/composables/wordCardEntry'
import {
  PUBLIC_APP_VERSION,
  PUBLIC_LEGAL_SUBJECT_NAME,
  PUBLIC_MINI_PROGRAM_FILING_NUMBER,
} from '@/config/public-app-metadata'
import { useBuddyData } from '@/data/buddy/facade'
import { useLearningData } from '@/data/learning'
import { isLevelShown } from '@/domain/account-level'
import { describeMembership } from '@/domain/entitlements'
import { describeBadgeGallery } from '@/domain/growth-badges'
import { describePracticeSummary } from '@/domain/practice-summary'
import { describeResumeTarget } from '@/domain/resume'
import { hasPaidWordbook } from '@/domain/wordbook-access'
import { describeWordbookDetail, describeWordbookWords } from '@/domain/wordbook-detail'
import { getAccountAvatarFallbackUrl } from '@/services/account-avatar-fallback'
import { formatCacheSize, useAppCacheService } from '@/services/app-cache'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { createLearningSummaryStorage } from '@/services/learning-summary-storage'
import { showToast } from '@/services/toast'
import { openMembershipPurchase, openWordbookUnlock } from '@/services/wordbook-unlock'
import { useAccountStore } from '@/stores/account'
import { usePreferenceStore } from '@/stores/preferences'

definePage({ layout: false })

const account = useAccountStore()
const loginRequired = computed(() => !account.isAuthenticated.value)
const learning = useLearningData()
const preferences = usePreferenceStore()
const pageCanvasStyle = usePageCanvas()
const appCache = useAppCacheService()
const learningSummaryStorage = createLearningSummaryStorage()
const learningSnapshot = useLearningSnapshot(learning)
const cachedLearningSummary = ref<LearningSummarySnapshot>({})
const cachedSummaryAccountId = ref<string | null>(null)
const displayedProgressSummary = computed(() => (
  learningSnapshot.value.progressReady
    ? {
        wordbooks: learningSnapshot.value.wordbooks,
        activeWordbookId: learningSnapshot.value.activeWordbookId,
        progress: learningSnapshot.value.progress,
      }
    : cachedLearningSummary.value.progress
))
const progressAvailable = computed(() => displayedProgressSummary.value !== undefined)
const displayedWordbooks = computed(() => displayedProgressSummary.value?.wordbooks ?? [])
const displayedProgress = computed(() => displayedProgressSummary.value?.progress ?? null)
const growthOwnerAccountId = ref<string | null>(null)
const growth = computed(() => (
  !loginRequired.value && growthOwnerAccountId.value === account.currentAccount.value?.id
    ? learningSnapshot.value.growth
    : null
))
const loadingLearning = ref(!learningSnapshot.value.ready)
const learningError = ref('')
const growthLoading = ref(true)
// The badge after the name, only once the Server reports configured levels.
const accountLevel = computed(() => {
  const level = growth.value?.level
  return isLevelShown(level) ? level.level : null
})
const badgeCount = computed(() => describeBadgeGallery(growth.value)?.filter(item => item.earned).length ?? null)
function openBadges() {
  uni.navigateTo({ url: '/pages/badges/index' })
}
// 学习伙伴: the current buddy's name and art; the balance comes from the growth overview.
const buddies = useBuddyData()
const buddySnapshot = ref(buddies.getSnapshot())
const buddyBundle = ref<BuddyBundle | null>(null)
const buddyBundleFailed = ref(false)
const buddyLoading = ref(true)
const buddyRequestFailed = ref(false)
const buddyShownKey = ref('')
const buddyRenderRevision = ref(0)
// Bumped on each page show so the wall peek replays then, and only then.
const buddyEntranceKey = ref(0)
const buddyFrameKey = computed(() => buddyBundle.value
  ? `${buddyBundle.value.buddyId}:${buddyBundle.value.form}:${buddyBundle.value.version}:${buddyRenderRevision.value}`
  : '')
const buddyFrames = computed(() => buddyBundle.value ? [{ key: buddyFrameKey.value, bundle: buddyBundle.value }] : [])
const buddyArtReady = computed(() => buddyShownKey.value === buddyFrameKey.value && !!buddyFrameKey.value && !buddyBundleFailed.value)
const buddyArtLoading = computed(() => !buddyBundleFailed.value && !buddyRequestFailed.value
  && (buddyLoading.value || (!!buddyBundle.value && !buddyArtReady.value)))
let buddyRequest = 0
let profileGeneration = 0
// Membership per account: undefined while unknown, so a member never sees the open-membership row flash.
const membershipRead = ref<{ accountId: string, value: ReturnType<typeof describeMembership> } | null>(null)
const membership = computed(() => (
  membershipRead.value && membershipRead.value.accountId === account.currentAccount.value?.id
    ? membershipRead.value.value
    : undefined
))

/** Only a known non-member sees the row, and only while a paid wordbook is published. */
const showMembershipEntry = computed(() => (
  !loginRequired.value && membership.value === null && hasPaidWordbook(learningSnapshot.value.wordbooks)
))

/** Optional detail: a failed read keeps the last known state and shows no membership row. */
function loadMembership(accountId: string | undefined) {
  if (!accountId)
    return
  // Started on a fresh tick, so even a synchronous failure stays inside this optional region.
  Promise.resolve()
    .then(() => learning.listEntitlements())
    .then((entitlements) => {
      if (account.currentAccount.value?.id !== accountId)
        return
      membershipRead.value = { accountId, value: describeMembership(entitlements, new Date()) }
    })
    .catch(() => {})
}
// The facade clears its snapshot on an account switch, so following it never shows another account's buddy.
const stopBuddySnapshot = buddies.subscribe(value => buddySnapshot.value = value)
onUnmounted(stopBuddySnapshot)
const currentBuddyName = computed(() => {
  const id = buddySnapshot.value.state?.currentBuddyId
  return id ? buddySnapshot.value.catalog.find(item => item.id === id)?.name ?? null : null
})
const buddyEntryDetail = computed(() => {
  const balance = growth.value ? `积分余额 ${growth.value.pointsBalance}` : '积分余额 —'
  if (!buddySnapshot.value.ready)
    return buddyRequestFailed.value ? `伙伴暂不可用 · ${balance}` : '正在加载伙伴'
  return currentBuddyName.value ? `当前 ${currentBuddyName.value} · ${balance}` : `选择一位伙伴 · ${balance}`
})
const accountSheetOpen = ref(false)
// 练习积累: the summary line needs only the growth overview; the last seven days load with the dialog.
const practiceDialogOpen = ref(false)
const activityLoading = ref(false)
const activityError = ref('')
const completedWordbooks = ref<number | null>(null)
const practiceSummary = computed(() => (
  growth.value ? describePracticeSummary(growth.value) : null
))
const overallActivity = computed(() => (
  loginRequired.value
    ? null
    : learningSnapshot.value.overallActivity ?? cachedLearningSummary.value.overallActivity ?? null
))
const wordbookDetailOpen = ref(false)
// The cover flies out of its Profile card and back (#98); it hides there until the detail has closed.
const wordbookDetailShown = ref(false)
const wordbookDetailSource = ref<WordbookDetailSource | null>(null)
const pageInstance = getCurrentInstance()
// 继续学习 exists only when it can land on a real question (ADR 0028).
const resumeTarget = ref<ResumeTarget | null>(null)
const resumeAction = computed(() => resumeTarget.value ? describeResumeTarget(resumeTarget.value) : null)
const contentInfoSheetOpen = ref(false)
const confirmDialog = ref<{
  title: string
  description: string
  confirmText: string
  onConfirm?: () => void
} | null>(null)
const cacheBytes = ref<number | null>(null)
let learningLoadPromise: Promise<void> | undefined
let learningLoadGeneration = -1
let learningRequest = 0

watch(() => account.currentAccount.value?.id, () => {
  profileGeneration++
  buddyRequest++
  cachedLearningSummary.value = {}
  cachedSummaryAccountId.value = null
  growthOwnerAccountId.value = null
  growthLoading.value = true
  learningError.value = ''
  loadingLearning.value = true
  practiceDialogOpen.value = false
  wordbookDetailOpen.value = false
  wordbookDetailShown.value = false
  resumeTarget.value = null
  activityError.value = ''
  completedWordbooks.value = null
  buddyBundle.value = null
  buddyRenderRevision.value++
  buddyBundleFailed.value = false
  buddyRequestFailed.value = false
  buddyLoading.value = true
  buddyShownKey.value = ''
  buddySnapshot.value = buddies.getSnapshot()
}, { flush: 'sync' })

function openBuddies() {
  uni.navigateTo({ url: '/pages/buddies/index' })
}

const wechatLogin = useWechatLogin({
  account,
  onLoggedIn: async () => {
    await learningLoadPromise
    await syncProfile()
  },
})
const profileVisible = ref(false)

watch(account.reloginPromptPending, (pending) => {
  if (!profileVisible.value || !pending || !account.consumeReloginPrompt())
    return
  void wechatLogin.show()
}, { immediate: true })

function showPendingReloginPrompt() {
  if (!account.consumeReloginPrompt())
    return
  void wechatLogin.show()
}

// No fallback to the first wordbook: without a choice the card offers the library instead.
const activeWordbookId = computed<WordbookId>(() => displayedProgressSummary.value?.activeWordbookId ?? '')
const currentWordbook = computed(() => (
  displayedWordbooks.value.find(wordbook => wordbook.id === activeWordbookId.value)
  ?? null
))
const completedWordCount = computed(() => Math.max(
  0,
  displayedProgress.value?.completedWordCount ?? currentWordbook.value?.completedWordCount ?? 0,
))
const vocabularyTotal = computed(() => Math.max(
  0,
  displayedProgress.value?.vocabularyTotal ?? currentWordbook.value?.vocabularyTotal ?? 0,
))
const progressValue = computed(() => {
  if (vocabularyTotal.value === 0)
    return 0

  return Math.min(completedWordCount.value / vocabularyTotal.value, 1)
})
// Opening the dialog reads the clock once, so "今天 / 昨天" stay put while it is shown.
const wordbookDetail = computed(() => (
  currentWordbook.value
    ? describeWordbookDetail({
        ...currentWordbook.value,
        completedWordCount: completedWordCount.value,
        vocabularyTotal: vocabularyTotal.value,
      }, new Date())
    : null
))
// The same tracks the home deck loads; the list stays out of the detail until they are here (#134).
const wordbookWords = computed(() => {
  const wordbookId = currentWordbook.value?.id
  if (!wordbookId)
    return null
  const tracks = learningSnapshot.value.wordTracks.filter(track => track.wordbookId === wordbookId)
  const locked = learningSnapshot.value.lockedWords.filter(word => word.wordbookId === wordbookId)
  return tracks.length || locked.length ? describeWordbookWords(tracks, locked) : null
})
const { motionClasses } = usePageBlurTransition('profile', () => (
  account.sessionConfirmation.value !== 'checking' && account.sessionConfirmation.value !== 'unavailable'
))
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))
const accountDisplayName = computed(() => {
  const displayName = account.currentAccount.value?.displayName
  if (displayName)
    return displayName
  return '未登录'
})
const accountAvatarFallbackUrl = computed(() => (
  getAccountAvatarFallbackUrl(preferences.resolvedTheme.value === 'light' ? 'light' : 'dark')
))
const accountHeaderAvatarUrl = computed(() => {
  if (!account.isAuthenticated.value)
    return null
  return account.currentAccount.value?.avatarUrl ?? accountAvatarFallbackUrl.value
})
const wordbookCover = useImageResource(() => currentWordbook.value?.thumbnailUrl || currentWordbook.value?.coverUrl)
const accountStatusText = computed(() => {
  if (account.status.value === 'idle' || account.status.value === 'restoring')
    return '正在恢复账户状态'
  if (account.isAuthenticated.value) {
    return `ID: ${account.currentAccount.value?.id.slice(0, 8) ?? ''}`
  }
  return ''
})

function extractClipboardErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'errMsg' in error && typeof error.errMsg === 'string')
    return error.errMsg
  if (error instanceof Error)
    return error.message
  return ''
}

function writeClipboard(data: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    uni.setClipboardData({
      data,
      success: () => resolve(),
      fail: reject,
    })
  })
}

let copyingAccountId = false

async function copyAccountId() {
  const accountId = account.currentAccount.value?.id
  if (!account.isAuthenticated.value || !accountId || copyingAccountId)
    return

  copyingAccountId = true
  try {
    await writeClipboard(accountId)
    // WeChat shows its own success prompt for setClipboardData; keep the branded toast on H5.
    // #ifdef H5
    showToast('账户 ID 已复制', 'success')
    // #endif
  }
  catch (error) {
    const detail = extractClipboardErrorMessage(error)
    const lower = detail.toLowerCase()
    console.warn('[profile] copyAccountId failed:', detail || error)

    if (lower.includes('not declared')) {
      showToast('暂无法复制，请进入「我的档案」查看', 'error')
      return
    }

    // #ifdef MP-WEIXIN
    if (lower.includes('privacy') || lower.includes('authorize')) {
      const authorized = await account.requestPrivacyAuthorization()
      if (authorized) {
        try {
          await writeClipboard(accountId)
          return
        }
        catch (retryError) {
          console.warn('[profile] copyAccountId retry failed:', extractClipboardErrorMessage(retryError) || retryError)
        }
      }
      showToast('同意隐私保护指引后才能复制账户 ID', 'error')
      return
    }
    // #endif

    if (lower.includes('auth deny') || lower.includes('permission')) {
      showToast('未获得剪贴板权限，请授权后重试', 'error')
      return
    }

    showToast('复制失败，请重试', 'error')
  }
  finally {
    copyingAccountId = false
  }
}
const accountActionLabel = computed(() => {
  let label = account.isAuthenticated.value ? '我的档案' : '微信登录'
  // #ifdef H5
  if (!account.isAuthenticated.value)
    label = '注册/登录账户'
  // #endif
  return label
})
const themePreference = computed({
  get: () => preferences.theme.value,
  set: (value: ThemePreference) => preferences.setTheme(value),
})
const cacheSizeLabel = computed(() => (
  cacheBytes.value === null ? '暂不可用' : formatCacheSize(cacheBytes.value)
))

async function syncProfile(force = false) {
  if (learningLoadPromise && learningLoadGeneration === profileGeneration)
    return learningLoadPromise

  const request = ++learningRequest
  learningLoadGeneration = profileGeneration
  learningLoadPromise = (async () => {
    let generation = profileGeneration
    const isCurrent = () => request === learningRequest && generation === profileGeneration
    loadingLearning.value = true
    growthLoading.value = true
    learningError.value = ''

    try {
      await bootstrapApplication({ force })
      if (request !== learningRequest)
        return
      generation = profileGeneration
      learningLoadGeneration = generation
      const accountId = account.currentAccount.value?.id
      if (accountId && cachedSummaryAccountId.value !== accountId) {
        cachedLearningSummary.value = learningSummaryStorage.read(accountId)
        cachedSummaryAccountId.value = accountId
      }
      // The buddy art may be slow; it never holds up progress.
      void loadBuddyEntry(accountId)
      loadMembership(accountId)
      await Promise.all([
        loadProfileProgress(accountId, generation),
        loadProfileGrowth(accountId, generation),
      ])
    }
    catch {
      if (isCurrent())
        failProfilePreparation()
    }
  })().finally(() => {
    if (request === learningRequest)
      learningLoadPromise = undefined
  })

  return learningLoadPromise
}

/** Each region owns its request, so a failed region can retry while its neighbour is still slow. */
let progressRead: { generation: number, promise: Promise<void> } | undefined
let growthRead: { generation: number, promise: Promise<void> } | undefined

function loadProfileProgress(accountId: string | undefined, generation: number): Promise<void> {
  if (progressRead?.generation === generation)
    return progressRead.promise
  loadingLearning.value = true
  learningError.value = ''
  const pending = learning.loadProgress()
    .then((snapshot) => {
      if (!accountId || generation !== profileGeneration)
        return
      learningSummaryStorage.writeProgress(accountId, {
        wordbooks: snapshot.wordbooks,
        activeWordbookId: snapshot.activeWordbookId,
        progress: snapshot.progress
          ? {
              wordbookId: snapshot.progress.wordbookId,
              completedWordCount: snapshot.progress.completedWordCount,
              vocabularyTotal: snapshot.progress.vocabularyTotal,
            }
          : null,
      })
      cachedLearningSummary.value = learningSummaryStorage.read(accountId)
    })
    .catch(() => {
      if (generation === profileGeneration)
        learningError.value = '学习进度暂时无法加载，请稍后重试。'
    })
    .finally(() => {
      if (generation === profileGeneration)
        loadingLearning.value = false
      if (progressRead?.promise === pending)
        progressRead = undefined
    })
  progressRead = { generation, promise: pending }
  return pending
}

function loadProfileGrowth(accountId: string | undefined, generation: number): Promise<void> {
  if (growthRead?.generation === generation)
    return growthRead.promise
  growthLoading.value = true
  const pending = learning.loadGrowth()
    .then(() => {
      if (generation === profileGeneration && account.currentAccount.value?.id === accountId)
        growthOwnerAccountId.value = accountId ?? null
    })
    .catch(() => {})
    .finally(() => {
      if (generation === profileGeneration)
        growthLoading.value = false
      if (growthRead?.promise === pending)
        growthRead = undefined
    })
  growthRead = { generation, promise: pending }
  return pending
}

function failProfilePreparation() {
  learningError.value = account.isAuthenticated.value ? '暂时无法加载，请稍后重试。' : '登录后查看你的学习记录。'
  loadingLearning.value = false
  growthLoading.value = false
  buddyLoading.value = false
  buddyRequestFailed.value = true
}

async function retryProfileResource(resource: 'progress' | 'growth') {
  const generation = profileGeneration
  if (resource === 'progress') {
    loadingLearning.value = true
    learningError.value = ''
  }
  else {
    growthLoading.value = true
  }
  try {
    await bootstrapApplication({ force: true })
    if (generation !== profileGeneration)
      return
    const accountId = account.currentAccount.value?.id
    await (resource === 'progress'
      ? loadProfileProgress(accountId, generation)
      : loadProfileGrowth(accountId, generation))
  }
  catch {
    if (generation === profileGeneration)
      failProfilePreparation()
  }
}

/** Signed in: 我的档案. Signed out: the existing login flow. */
function openAccount() {
  if (account.status.value === 'restoring')
    return
  // #ifdef MP-WEIXIN
  if (loginRequired.value) {
    void wechatLogin.show()
    return
  }
  // #endif
  if (account.isAuthenticated.value) {
    uni.navigateTo({ url: '/pages/account/index' })
    return
  }
  // #ifdef H5
  accountSheetOpen.value = true
  // #endif
}

function closeAccountSheet() {
  accountSheetOpen.value = false
}

async function startQqOAuthLogin() {
  try {
    await account.startQqOAuth()
  }
  catch {
    showToast(account.error.value?.message ?? 'QQ 授权暂时无法启动', 'error')
  }
}

function openConfirmDialog(options: NonNullable<typeof confirmDialog.value>) {
  confirmDialog.value = options
}

function closeConfirmDialog() {
  confirmDialog.value = null
}

function handleConfirmDialog() {
  const onConfirm = confirmDialog.value?.onConfirm
  closeConfirmDialog()
  onConfirm?.()
}

function setTheme(value: ThemePreference) {
  try {
    themePreference.value = value
  }
  catch {
    showToast('主题设置未能保存', 'error')
  }
}

function refreshCacheSize() {
  try {
    cacheBytes.value = appCache.getSummary().bytes
  }
  catch {
    cacheBytes.value = null
  }
}

function confirmClearCache() {
  let summary: ReturnType<typeof appCache.getSummary>
  try {
    summary = appCache.getSummary()
  }
  catch {
    showToast('暂时无法读取缓存', 'error')
    return
  }

  if (summary.bytes === 0) {
    showToast('暂无可清理的缓存')
    return
  }

  openConfirmDialog({
    title: '清理临时缓存？',
    description: `将清理 ${formatCacheSize(summary.bytes)} 临时缓存。账号、设置和学习记录不会被删除。`,
    confirmText: '清理',
    onConfirm: () => {
      try {
        const clearResult = appCache.clear()
        cacheBytes.value = clearResult.remainingBytes
        const hasRemainingCache = clearResult.remainingEntryCount > 0
          || clearResult.remainingBytes > 0
        showToast(hasRemainingCache ? '部分缓存未能清理' : '缓存已清理', hasRemainingCache ? 'error' : 'success')
      }
      catch {
        refreshCacheSize()
        showToast('缓存没有清理，请重试', 'error')
      }
    },
  })
}

async function openPrivacyPolicy() {
  try {
    await account.openPrivacyContract()
  }
  catch { showToast('暂时无法打开隐私政策，请稍后重试。', 'error') }
}

function openUserAgreement() {
  uni.navigateTo({ url: '/pages/agreement/index' })
}

function openContentInfoSheet() {
  contentInfoSheetOpen.value = true
}

function closeContentInfoSheet() {
  contentInfoSheetOpen.value = false
}

/** The 学习伙伴 entry is optional company: without a buddy or art it keeps its placeholder. */
async function loadBuddyEntry(accountId: string | undefined) {
  if (!accountId)
    return
  const request = ++buddyRequest
  buddyLoading.value = true
  buddyRequestFailed.value = false
  try {
    const bundle = await buddies.loadCurrentBundle()
    if (account.currentAccount.value?.id !== accountId || request !== buddyRequest)
      return
    if (bundle?.buddyId !== buddyBundle.value?.buddyId || bundle?.version !== buddyBundle.value?.version || bundle?.form !== buddyBundle.value?.form) {
      buddyBundleFailed.value = false
      buddyShownKey.value = ''
      buddyRenderRevision.value++
      buddyBundle.value = bundle
    }
    else if (buddyBundleFailed.value) {
      // A deliberate retry remounts the failed native images, even at the same bundle URL.
      buddyBundleFailed.value = false
      buddyShownKey.value = ''
      buddyRenderRevision.value++
    }
  }
  catch {
    if (request === buddyRequest)
      buddyRequestFailed.value = true
  }
  finally {
    if (request === buddyRequest)
      buddyLoading.value = false
  }
}

function buddyShown(key: string) {
  if (key === buddyFrameKey.value)
    buddyShownKey.value = key
}

function buddyFailed(key: string) {
  if (key === buddyFrameKey.value)
    buddyBundleFailed.value = true
}

function measureWordbookCover(): Promise<WordbookDetailSource | null> {
  return new Promise((resolve) => {
    uni.createSelectorQuery()
      .in(pageInstance?.proxy)
      .select('.wordbook-switch')
      .boundingClientRect((rect) => {
        const box = rect as { left?: number, top?: number, width?: number, height?: number } | null
        resolve(box?.width && box.height ? { left: box.left ?? 0, top: box.top ?? 0, width: box.width, height: box.height } : null)
      })
      .exec()
  })
}

/** The detail opens at once; the unfinished question group, if any, arrives after its own read. */
async function openWordbookDetail() {
  if (wordbookDetailOpen.value)
    return
  const wordbookId = activeWordbookId.value
  const accountId = account.currentAccount.value?.id
  wordbookDetailSource.value = await measureWordbookCover()
  wordbookDetailShown.value = true
  wordbookDetailOpen.value = true
  resumeTarget.value = null
  if (!wordbookId || !accountId)
    return
  // Profile can open before the home deck has loaded the words; the list is optional detail.
  if (!wordbookWords.value)
    learning.loadLearning().catch(() => {})
  try {
    const target = await learning.getResumeTarget(wordbookId)
    if (account.currentAccount.value?.id === accountId && activeWordbookId.value === wordbookId && wordbookDetailOpen.value)
      resumeTarget.value = target
  }
  catch {}
}

/** A locked word asks for access; any other opens that word's questions. */
function openWordbookWord(tile: WordbookWordTile) {
  const wordbookId = currentWordbook.value?.id
  if (!wordbookId)
    return
  if (tile.locked) {
    openWordbookUnlock(wordbookId)
    return
  }
  wordbookDetailOpen.value = false
  uni.navigateTo({ url: wordCardEntryUrl({ word: tile.word, wordbookId }) })
}

function openWordbooks() {
  uni.navigateTo({ url: '/pages/wordbooks/index?from=profile' })
}

function resumeLearning() {
  const target = resumeTarget.value
  if (!target)
    return
  wordbookDetailOpen.value = false
  uni.navigateTo({
    url: `/pages/session/index?word=${encodeURIComponent(target.word)}&wordbook=${encodeURIComponent(target.wordbookId)}`,
  })
}

/** The last seven days are optional detail: a failure only replaces the chart with a short note. */
async function openPracticeDialog() {
  practiceDialogOpen.value = true
  const accountId = account.currentAccount.value?.id
  if (!accountId || activityLoading.value)
    return
  activityLoading.value = true
  activityError.value = ''
  // Optional detail as well: unknown simply reads "—".
  learning.getCompletedWordbookCount()
    .then((count) => {
      if (account.currentAccount.value?.id === accountId)
        completedWordbooks.value = count
    })
    .catch(() => {})
  try {
    const value = await learning.getOverallActivity()
    learningSummaryStorage.writeOverallActivity(accountId, value)
    if (account.currentAccount.value?.id === accountId)
      cachedLearningSummary.value = learningSummaryStorage.read(accountId)
  }
  catch {
    if (account.currentAccount.value?.id === accountId)
      activityError.value = '近 7 天记录暂时无法加载。'
  }
  finally {
    activityLoading.value = false
  }
}

onLoad(() => {
  refreshCacheSize()
  void syncProfile()
})
onShow(() => {
  profileVisible.value = true
  // The buddy greets once per visit; theme switches and data refreshes keep it settled.
  buddyEntranceKey.value++
  showPendingReloginPrompt()
  refreshCacheSize()
  void syncProfile()
})
onHide(() => {
  profileVisible.value = false
})
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell active-nav="profile" :header-scrolled="headerScrolled">
    <view
      class="profile-page-content w-full flex flex-1 flex-col gap-ctxa-5 px-ctxa-4 pt-ctxa-6 ctxa-page-motion"
      :class="[motionClasses, { 'profile-page-paused': !profileVisible }]"
    >
      <view
        class="flex flex-col gap-ctxa-4 pb-ctxa-2 ctxa-motion-layer ctxa-stagger-0"
      >
        <CtxaAccountHeader
          :display-name="accountDisplayName"
          :status-text="accountStatusText"
          :action-label="accountActionLabel"
          :show-action-label="loginRequired"
          :has-badges="!loginRequired"
          :avatar-url="accountHeaderAvatarUrl"
          :avatar-fallback-url="accountAvatarFallbackUrl"
          :busy="account.status.value === 'restoring'"
          :active="profileVisible"
          :level="accountLevel"
          :member-label="membership?.name ?? null"
          @open="openAccount"
        >
          <template #badges>
            <view
              v-if="!loginRequired"
              class="profile-badges relative h-[20px] flex flex-none items-center justify-center gap-[2px] rounded-ctxa-round bg-ctxa-buddy-stage-chip pl-[8px] pr-[6px] text-[11px] text-ctxa-accent-strong font-700 leading-none"
              role="button"
              tabindex="0"
              :aria-label="badgeCount === null ? '查看我的勋章' : `已获得 ${badgeCount} 枚勋章，查看我的勋章`"
              @tap.stop="openBadges"
            >
              <text>{{ badgeCount === null ? '勋章' : `勋章 ${badgeCount}` }}</text>
              <view class="i-hugeicons-arrow-right-01 h-[12px] w-[12px] flex-none opacity-80" aria-hidden="true" />
            </view>
          </template>
          <!-- #99: the buddy peeks from the right edge of the card; it hides without a buddy or art. -->
          <template v-if="!loginRequired" #buddy>
            <view v-if="buddyArtLoading && !buddyArtReady" class="profile-skeleton absolute bottom-[14px] right-[14px] h-[88px] w-[72px] rounded-ctxa-md" aria-hidden="true" />
            <view
              v-for="frame in buddyFrames"
              :key="frame.key"
              class="profile-resource-image absolute bottom-0 left-0 right-0"
              :class="buddyArtReady ? 'opacity-100' : 'opacity-0'"
            >
              <CtxaBuddyPeek
                v-for="entrance in [buddyEntranceKey]"
                v-show="!buddyBundleFailed"
                :key="entrance"
                :bundle="frame.bundle"
                :size="150"
                wait-for-layers
                :active="profileVisible"
                :animate="entrance > 0"
                :label="currentBuddyName ?? '伙伴'"
                @shown="buddyShown(frame.key)"
                @failed="buddyFailed(frame.key)"
              />
            </view>
          </template>
          <template v-if="!loginRequired" #pill>
            <view
              class="profile-buddy h-[30px] max-w-full inline-flex items-center gap-[4px] rounded-ctxa-round bg-ctxa-surface pl-[12px] pr-[8px] text-[12.5px] text-ctxa-ink-secondary tabular-nums"
              role="button"
              tabindex="0"
              :aria-label="`学习伙伴，${buddyEntryDetail}`"
              :aria-busy="buddyArtLoading ? 'true' : undefined"
              @tap.stop="openBuddies"
            >
              <view v-if="!buddySnapshot.ready && !buddyRequestFailed" class="profile-skeleton h-[10px] w-[120px] rounded-ctxa-round" aria-hidden="true" />
              <text v-else class="overflow-hidden text-ellipsis whitespace-nowrap" aria-hidden="true">
                {{ buddyEntryDetail }}
              </text>
              <view class="i-hugeicons-arrow-right-01 h-[13px] w-[13px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
            </view>
          </template>
          <template #status>
            <view v-if="accountStatusText" class="h-[20px] flex items-center">
              <text class="text-[13px] text-ctxa-ink-secondary leading-[1.45] tabular-nums">
                {{ accountStatusText }}
              </text>
              <view
                v-if="account.isAuthenticated.value"
                class="profile-account-id-copy relative ml-[4px] h-[20px] w-[22px] flex flex-none items-center justify-center rounded-ctxa-sm text-[13px] text-ctxa-ink-tertiary"
                role="button"
                tabindex="0"
                aria-label="复制完整账户 ID"
                @tap.stop="copyAccountId"
              >
                <view class="i-hugeicons-copy-01" aria-hidden="true" />
              </view>
            </view>
          </template>
        </CtxaAccountHeader>
        <!-- Members carry the seal instead and renew from 我的档案. -->
        <view
          v-if="showMembershipEntry"
          class="profile-member-row min-h-[64px] flex items-center gap-ctxa-3 rounded-ctxa-lg bg-ctxa-surface px-ctxa-4 py-ctxa-3"
          role="button"
          tabindex="0"
          aria-label="开通 Contexta 会员，学习全部付费词本"
          hover-class="profile-member-row--pressed"
          @tap="openMembershipPurchase"
        >
          <view class="h-[36px] w-[36px] flex flex-none items-center justify-center rounded-[12px] bg-ctxa-surface-muted text-ctxa-accent" aria-hidden="true">
            <view class="i-hugeicons-crown h-[18px] w-[18px]" />
          </view>
          <view class="min-w-0 flex flex-1 flex-col" aria-hidden="true">
            <text class="text-[15px] text-ctxa-ink font-700 leading-[1.4]">
              Contexta 会员
            </text>
            <text class="text-[13px] text-ctxa-ink-secondary leading-[1.45]">
              全部付费词本都能学，不自动续费
            </text>
          </view>
          <view class="flex flex-none items-center gap-[2px] text-[13px] text-ctxa-accent-strong font-700" aria-hidden="true">
            <text>开通</text>
            <view class="i-hugeicons-arrow-right-01 h-[14px] w-[14px]" />
          </view>
        </view>
      </view>

      <view
        class="flex flex-col gap-ctxa-3"
      >
        <!-- Motion layers stay mounted; asynchronous resources only replace their interior. -->
        <view class="ctxa-motion-layer ctxa-stagger-2">
          <text class="block px-ctxa-1 pt-ctxa-1 text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            学习进度
          </text>
        </view>

        <!-- Reserve the summary's 64px before growth arrives, independently of progress. -->
        <view v-show="!loginRequired" class="ctxa-motion-layer ctxa-stagger-3">
          <view
            v-if="practiceSummary"
            class="profile-buddy profile-content-reveal min-h-[64px] flex items-center gap-ctxa-3 rounded-ctxa-lg bg-ctxa-surface px-ctxa-4 py-ctxa-3"
            role="button"
            tabindex="0"
            :aria-label="practiceSummary.label"
            @tap="openPracticeDialog"
          >
            <text class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] text-ctxa-ink-secondary leading-[1.4] tabular-nums">
              {{ practiceSummary.line }}
            </text>
            <view class="i-hugeicons-arrow-right-01 h-[18px] w-[18px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
          </view>
          <view v-else-if="growthLoading" class="min-h-[64px] flex items-center rounded-ctxa-lg bg-ctxa-surface px-ctxa-4" aria-label="练习积累加载中" aria-busy="true">
            <view class="profile-skeleton h-[10px] max-w-full w-[220px] rounded-ctxa-round" aria-hidden="true" />
          </view>
          <view v-else class="min-h-[64px] flex items-center justify-between gap-ctxa-3 rounded-ctxa-lg bg-ctxa-surface px-ctxa-4">
            <text class="text-[13px] text-ctxa-ink-secondary">
              练习积累暂不可用
            </text>
            <view class="min-h-[44px] flex items-center text-[14px] text-ctxa-accent-strong font-700" role="button" tabindex="0" aria-label="重新载入练习积累" @tap="retryProfileResource('growth')">
              重新载入
            </view>
          </view>
        </view>

        <view class="ctxa-motion-layer ctxa-stagger-4">
          <view v-if="loginRequired" class="min-h-[70px] flex items-center rounded-ctxa-lg bg-ctxa-surface p-ctxa-4">
            <text class="text-[16px] text-ctxa-ink-tertiary">
              —
            </text>
          </view>
          <view v-else-if="!progressAvailable && loadingLearning && !learningError" class="flex items-stretch gap-ctxa-4 rounded-ctxa-lg bg-ctxa-surface p-ctxa-4" aria-label="学习数据加载中" aria-busy="true">
            <view class="profile-skeleton h-[80px] w-[64px] flex-none rounded-ctxa-sm" aria-hidden="true" />
            <view class="min-w-0 flex flex-1 flex-col justify-between py-ctxa-1" aria-hidden="true">
              <view class="profile-skeleton h-[20px] max-w-full w-[120px] rounded-ctxa-sm" />
              <view class="flex flex-col gap-ctxa-2">
                <view class="profile-skeleton h-[17px] w-full rounded-ctxa-sm" />
                <view class="profile-skeleton h-[6px] w-full rounded-ctxa-round" />
              </view>
            </view>
          </view>
          <view v-else-if="!progressAvailable && learningError" class="min-h-[112px] flex items-center justify-between gap-ctxa-3 rounded-ctxa-lg bg-ctxa-surface p-ctxa-4" role="alert">
            <text class="text-[14px] text-ctxa-ink-secondary leading-[1.55]">
              暂不可用
            </text>
            <view class="min-h-[44px] flex items-center text-[14px] text-ctxa-accent-strong font-700" role="button" tabindex="0" aria-label="重新载入学习进度" @tap="retryProfileResource('progress')">
              重新载入
            </view>
          </view>
          <!-- No current wordbook: the card is an entry row into the library, written like the member row. -->
          <view
            v-else-if="!currentWordbook"
            class="profile-wordbook-card min-h-[88px] flex items-center gap-ctxa-4 rounded-ctxa-lg bg-ctxa-surface p-ctxa-4"
            hover-class="profile-wordbook-card--pressed"
            role="button"
            tabindex="0"
            aria-label="查看词库"
            @tap="openWordbooks"
          >
            <view class="h-[48px] w-[48px] flex flex-none items-center justify-center rounded-[14px] bg-ctxa-surface-muted text-ctxa-accent" aria-hidden="true">
              <view class="i-hugeicons-library h-[24px] w-[24px]" />
            </view>
            <view class="min-w-0 flex flex-1 flex-col gap-ctxa-1">
              <text class="text-[17px] text-ctxa-ink font-700 leading-[1.35]">
                {{ displayedWordbooks.length ? '还没有选择词本' : '词本还在准备中' }}
              </text>
              <text class="text-[14px] text-ctxa-ink-secondary leading-[1.5]">
                {{ displayedWordbooks.length ? '选一本开始学习' : '上架后会出现在这里' }}
              </text>
            </view>
            <view class="i-hugeicons-arrow-right-01 h-[18px] w-[18px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
          </view>
          <!-- The whole card opens the wordbook detail (#98); only the cover goes to the library. -->
          <view
            v-else
            class="profile-content-reveal profile-wordbook-card overflow-hidden rounded-ctxa-lg bg-ctxa-surface p-ctxa-4"
            hover-class="profile-wordbook-card--pressed"
            role="button"
            tabindex="0"
            :aria-label="`查看${currentWordbook?.title ?? '当前词本'}的词本详情`"
            @tap="openWordbookDetail"
          >
            <view class="flex flex-col gap-ctxa-4">
              <view class="flex items-stretch gap-ctxa-4">
                <view
                  class="ctxa-book-thumb wordbook-switch relative h-[80px] w-[64px] flex-none overflow-hidden bg-ctxa-surface-strong"
                  :class="{ invisible: wordbookDetailShown }"
                  hover-stop-propagation
                  role="button"
                  tabindex="0"
                  :aria-label="`查看词库，当前学习的是${currentWordbook?.title ?? '当前词本'}`"
                  @tap.stop="openWordbooks"
                >
                  <view v-if="wordbookCover.loading.value" class="profile-skeleton absolute inset-0" aria-hidden="true" />
                  <!-- Full width and top aligned, like the flying cover of the detail, so the flight lands on this crop. -->
                  <image
                    v-for="image in wordbookCover.images.value"
                    :key="image.key"
                    class="profile-resource-image absolute left-0 top-0 w-full"
                    :class="wordbookCover.ready.value ? 'opacity-100' : 'opacity-0'"
                    :src="image.src"
                    mode="widthFix"
                    aria-hidden="true"
                    @load="wordbookCover.loaded(image)"
                    @error="wordbookCover.failed(image)"
                  />
                  <view v-if="!wordbookCover.loading.value && !wordbookCover.ready.value" class="absolute inset-0 flex items-center justify-center text-ctxa-ink-secondary">
                    <view class="i-hugeicons-catalogue h-[25px] w-[25px]" aria-hidden="true" />
                  </view>
                  <view class="absolute inset-x-0 bottom-0 min-h-5 flex items-end justify-center bg-ctxa-scrim px-ctxa-1 py-px" aria-hidden="true">
                    <text class="text-ctxa-brand-primary whitespace-nowrap text-center text-xs">
                      查看词库
                    </text>
                  </view>
                </view>

                <view class="min-w-0 flex flex-1 flex-col justify-between py-ctxa-1">
                  <view class="min-w-0 flex items-center justify-between gap-ctxa-2">
                    <text class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[17px] text-ctxa-ink font-700 leading-[1.35]">
                      {{ currentWordbook?.title ?? '当前词本' }}
                    </text>
                  </view>

                  <view class="flex flex-col gap-ctxa-2">
                    <view
                      class="flex items-baseline justify-between gap-ctxa-2"
                      role="text"
                      :aria-label="`完整学完 ${completedWordCount} / ${vocabularyTotal}`"
                    >
                      <text class="text-[13px] text-ctxa-ink-secondary leading-none" aria-hidden="true">
                        完整学完
                      </text>
                      <view class="inline-flex items-baseline gap-[3px] whitespace-nowrap tabular-nums" aria-hidden="true">
                        <text class="text-[17px] text-ctxa-ink font-700 leading-none">
                          {{ completedWordCount }}
                        </text>
                        <text class="text-[13px] text-ctxa-ink-tertiary leading-none">
                          / {{ vocabularyTotal }}
                        </text>
                      </view>
                    </view>
                    <CtxaProgress
                      :value="progressValue"
                      :label="`${currentWordbook?.title ?? '当前词本'}完整学完进度`"
                    />
                  </view>
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>

      <view
        class="flex flex-col gap-ctxa-3 ctxa-motion-layer ctxa-stagger-5"
      >
        <text
          class="text-[17px] text-ctxa-ink font-700 leading-[1.4]"
          role="heading"
          aria-level="2"
        >
          系统设置
        </text>

        <view
          class="overflow-hidden rounded-ctxa-md bg-ctxa-surface"
          role="group"
          aria-label="系统设置"
        >
          <view class="profile-setting-row flex items-center justify-between gap-ctxa-3 border-0 border-b border-ctxa-line border-solid px-ctxa-3 py-ctxa-3">
            <view class="min-w-0 flex items-center gap-ctxa-3">
              <text class="whitespace-nowrap text-[15px] text-ctxa-ink font-700 leading-[1.45]">
                主题
              </text>
            </view>
            <CtxaThemeSelector :model-value="themePreference" @update:model-value="setTheme" />
          </view>

          <view
            class="profile-setting-row profile-setting-button min-h-[56px] w-full flex items-center gap-ctxa-3 border-0 bg-transparent px-ctxa-3 py-ctxa-3 text-left"
            role="button"
            tabindex="0"
            :aria-label="`清理临时缓存，当前${cacheSizeLabel}`"
            hover-class="profile-setting-button--pressed"
            @tap="confirmClearCache"
          >
            <text class="min-w-0 flex-1 text-[15px] text-ctxa-ink font-700 leading-[1.45]">
              缓存
            </text>
            <text class="text-[13px] text-ctxa-ink-secondary leading-[1.45] tabular-nums">
              {{ cacheSizeLabel }}
            </text>
            <view class="i-hugeicons-arrow-right-01 flex-none text-[16px] text-ctxa-ink-tertiary" aria-hidden="true" />
          </view>
        </view>
      </view>

      <!-- #ifdef MP-WEIXIN -->
      <view class="flex flex-col gap-ctxa-3 ctxa-motion-layer ctxa-stagger-6">
        <text class="text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
          服务支持
        </text>
        <view class="overflow-hidden rounded-ctxa-md bg-ctxa-surface" role="group" aria-label="服务支持">
          <button
            class="profile-setting-row profile-setting-button min-h-[56px] w-full flex items-center justify-between gap-ctxa-3 border-0 border-b border-ctxa-line border-solid bg-transparent px-ctxa-3 py-ctxa-3 text-left"
            open-type="contact"
            hover-class="profile-setting-button--pressed"
            aria-label="联系 Contexta 客服"
          >
            <text class="min-w-0 flex-1 text-[15px] text-ctxa-ink font-700 leading-[1.45]">
              联系客服
            </text>
            <view class="i-hugeicons-arrow-right-01 flex-none text-[16px] text-ctxa-ink-tertiary" aria-hidden="true" />
          </button>
          <view
            class="profile-setting-row profile-setting-button min-h-[56px] flex items-center justify-between gap-ctxa-3 px-ctxa-3 py-ctxa-3"
            role="button"
            tabindex="0"
            aria-label="关于 Contexta"
            hover-class="profile-setting-button--pressed"
            @tap="openContentInfoSheet"
          >
            <text class="min-w-0 flex-1 text-[15px] text-ctxa-ink font-700 leading-[1.45]">
              关于 Contexta
            </text>
            <view class="i-hugeicons-arrow-right-01 flex-none text-[16px] text-ctxa-ink-tertiary" aria-hidden="true" />
          </view>
        </view>
      </view>
      <!-- #endif -->

      <text class="block px-ctxa-1 pt-ctxa-1 text-center text-[11px] text-ctxa-ink-tertiary leading-[1.45] tabular-nums opacity-60 ctxa-motion-layer ctxa-stagger-7" :aria-label="`版本 ${PUBLIC_APP_VERSION}`">
        v{{ PUBLIC_APP_VERSION }}
      </text>
    </view>

    <!-- #ifdef MP-WEIXIN -->
    <CtxaBottomSheet :open="wechatLogin.open.value" title="登录 Contexta" @close="wechatLogin.close">
      <view class="flex flex-col gap-ctxa-4 pt-ctxa-3">
        <text class="text-[16px] text-ctxa-ink-secondary leading-[1.6]">
          登录后，查看你的词库、学习进度与收藏。
        </text>
        <text v-if="wechatLogin.checking.value" class="text-[14px] text-ctxa-ink-secondary leading-[1.55]" role="status">
          正在确认登录状态…
        </text>
        <view v-else class="flex items-center gap-ctxa-1">
          <view
            class="h-[44px] w-[44px] flex flex-none items-center justify-center"
            role="checkbox"
            tabindex="0"
            :aria-checked="wechatLogin.agreed.value ? 'true' : 'false'"
            :aria-disabled="wechatLogin.submitting.value ? 'true' : undefined"
            aria-label="我已阅读并同意用户服务协议和隐私保护指引"
            @tap="!wechatLogin.submitting.value && (wechatLogin.agreed.value = !wechatLogin.agreed.value)"
          >
            <view class="h-[20px] w-[20px] flex items-center justify-center border rounded-ctxa-xs border-solid" :class="wechatLogin.agreed.value ? 'border-ctxa-action bg-ctxa-action text-ctxa-on-action' : 'border-ctxa-line-strong'">
              <view v-if="wechatLogin.agreed.value" class="i-hugeicons-tick-02 text-[16px]" aria-hidden="true" />
            </view>
          </view>
          <view class="min-w-0 flex flex-wrap items-center text-[16px] leading-[1.55]">
            <text class="text-ctxa-ink-secondary">
              我已阅读并同意
            </text>
            <view class="min-h-[44px] flex items-center text-ctxa-accent-strong" role="button" tabindex="0" aria-label="阅读用户服务协议" @tap="openUserAgreement">
              《用户服务协议》
            </view>
            <text class="text-ctxa-ink-secondary">
              和
            </text>
            <view class="min-h-[44px] flex items-center text-ctxa-accent-strong" role="button" tabindex="0" aria-label="阅读隐私保护指引" @tap="openPrivacyPolicy">
              《隐私保护指引》
            </view>
          </view>
        </view>
        <text v-if="wechatLogin.error.value" class="text-[16px] text-ctxa-negative leading-[1.55]" role="alert">
          {{ wechatLogin.error.value }}
        </text>
        <CtxaButton
          v-if="wechatLogin.needsPrivacy.value"
          open-type="agreePrivacyAuthorization"
          :disabled="!wechatLogin.ready.value || !wechatLogin.agreed.value"
          :loading="wechatLogin.submitting.value"
          @agree-privacy-authorization="wechatLogin.submit"
        >
          同意并登录
        </CtxaButton>
        <CtxaButton v-else :disabled="!wechatLogin.ready.value || !wechatLogin.agreed.value" :loading="wechatLogin.submitting.value" @click="wechatLogin.submit">
          {{ wechatLogin.error.value ? '重试登录' : '微信登录' }}
        </CtxaButton>
      </view>
    </CtxaBottomSheet>
    <!-- #endif -->

    <CtxaBottomSheet :open="contentInfoSheetOpen" title="关于 Contexta" @close="closeContentInfoSheet">
      <!-- A quiet summary line that separates the sheet title from the first subheading. -->
      <text class="block pt-ctxa-1 text-[14px] text-ctxa-ink-tertiary leading-[1.55]">
        奥尔森迪语境助手 · 英语词汇与语境练习
      </text>
      <text class="block pt-ctxa-5 text-[15px] text-ctxa-ink font-700 leading-[1.45]" role="heading" aria-level="2">
        内容说明
      </text>
      <view class="flex flex-col gap-ctxa-4 pt-ctxa-2 text-[16px] text-ctxa-ink-secondary leading-[1.65]">
        <text class="block">
          Contexta 提供英语词汇与语境练习，词本覆盖多种学习用途，你可以按自己的需要选择。
        </text>
        <text class="block">
          词义、例句、练习题、答案和解析均由 Contexta 编辑整理，审核后发布，用于词汇理解、语境判断和复习。
        </text>
        <text class="block">
          所有内容均为非官方内容，不收录第三方原题。词本中的雅思、托福等名称只表示学习用途，不代表 Contexta 与相关机构存在合作、授权或认证关系。
        </text>
        <text class="block">
          练习时发现题目有误，可以点题目页顶部左侧的反馈图标，选择问题类型后提交。
        </text>
        <!-- #ifdef MP-WEIXIN -->
        <view class="flex flex-wrap items-center">
          <text>其他问题请</text>
          <button
            class="about-contact-link mx-[2px] min-h-[44px] flex items-center border-0 bg-transparent p-0 text-[16px] text-ctxa-ink leading-[1.65] underline underline-offset-4"
            open-type="contact"
            hover-class="none"
            aria-label="联系 Contexta 客服"
          >
            联系客服
          </button>
          <text>。</text>
        </view>
        <!-- #endif -->
      </view>
      <view class="mt-ctxa-5 rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-4" role="group" aria-label="运营信息">
        <view class="min-h-[48px] flex items-start justify-between gap-ctxa-4 border-0 border-b border-ctxa-line border-solid py-ctxa-3">
          <text class="flex-none text-[14px] text-ctxa-ink-secondary leading-[1.5]">
            运营主体
          </text>
          <text class="min-w-0 text-right text-[14px] text-ctxa-ink leading-[1.5]">
            {{ PUBLIC_LEGAL_SUBJECT_NAME }}
          </text>
        </view>
        <view class="min-h-[48px] flex items-start justify-between gap-ctxa-4 py-ctxa-3">
          <text class="flex-none text-[14px] text-ctxa-ink-secondary leading-[1.5]">
            备案号
          </text>
          <text class="min-w-0 text-right text-[14px] text-ctxa-ink leading-[1.5] tabular-nums">
            {{ PUBLIC_MINI_PROGRAM_FILING_NUMBER }}
          </text>
        </view>
      </view>
      <!-- #ifdef MP-WEIXIN -->
      <view class="mt-ctxa-2 flex items-center justify-center text-[14px] text-ctxa-ink-secondary leading-[1.5]">
        <view
          class="privacy-link min-h-[44px] flex items-center px-ctxa-3 underline underline-offset-4"
          role="link"
          tabindex="0"
          aria-label="查看用户服务协议"
          @tap="openUserAgreement"
        >
          用户服务协议
        </view>
        <text class="text-ctxa-ink-tertiary" aria-hidden="true">
          ·
        </text>
        <view
          class="privacy-link min-h-[44px] flex items-center px-ctxa-3 underline underline-offset-4"
          role="link"
          tabindex="0"
          aria-label="查看隐私保护指引"
          @tap="openPrivacyPolicy"
        >
          隐私保护指引
        </view>
      </view>
      <!-- #endif -->
    </CtxaBottomSheet>

    <!-- #ifdef H5 -->
    <CtxaBottomSheet :open="accountSheetOpen" title="登录 Contexta" @close="closeAccountSheet">
      <view class="flex flex-col gap-ctxa-5 pt-ctxa-1">
        <view class="rounded-ctxa-md bg-ctxa-surface-muted p-ctxa-4">
          <text class="block text-[16px] text-ctxa-ink leading-[1.6]">
            登录后才能使用词库、训练、收藏与学习统计。
          </text>
        </view>
        <CtxaButton @click="startQqOAuthLogin">
          QQ 授权登录
        </CtxaButton>
      </view>
    </CtxaBottomSheet>
    <!-- #endif -->

    <CtxaPracticeDialog
      :open="practiceDialogOpen"
      :growth="growth"
      :summary="practiceSummary"
      :completed-wordbooks="completedWordbooks"
      :activity="overallActivity"
      :activity-error="activityError"
      :loading="activityLoading"
      @close="practiceDialogOpen = false"
    />

    <CtxaWordbookDetailDialog
      v-if="currentWordbook && wordbookDetail"
      :open="wordbookDetailOpen"
      :title="currentWordbook.title"
      :english-title="currentWordbook.englishTitle"
      :purpose="currentWordbook.purposeName"
      :theme="currentWordbook.themeName"
      :description="currentWordbook.description"
      :cover-url="currentWordbook.coverUrl || null"
      :detail="wordbookDetail"
      :source="wordbookDetailSource"
      :words="wordbookWords"
      @close="wordbookDetailOpen = false"
      @landing="wordbookDetailShown = false"
      @unlock="openWordbookUnlock(currentWordbook.id)"
      @word="openWordbookWord"
    >
      <template #action>
        <CtxaButton v-if="resumeAction" :aria-label="resumeAction.label" @click="resumeLearning">
          <view class="flex items-baseline justify-center gap-ctxa-2 leading-[1.4]">
            <text>{{ resumeAction.title }}</text>
            <text class="text-[13px] font-400 opacity-78">
              {{ resumeAction.detail }}
            </text>
          </view>
        </CtxaButton>
      </template>
    </CtxaWordbookDetailDialog>

    <CtxaConfirmDialog
      :open="Boolean(confirmDialog)"
      :title="confirmDialog?.title ?? ''"
      :description="confirmDialog?.description ?? ''"
      :confirm-text="confirmDialog?.confirmText ?? '确认'"
      @close="closeConfirmDialog"
      @confirm="handleConfirmDialog"
    />
  </CtxaAppShell>
</template>

<style scoped>
/* #ifdef H5 */
.profile-badges:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 3px;
}
/* #endif */
/* Extend downward, away from the ID copy hit area above. */
.profile-badges {
  cursor: pointer;
  transition: opacity 120ms var(--ctxa-ease), transform 120ms var(--ctxa-ease);
}

.profile-badges::after {
  content: '';
  position: absolute;
  top: -2px;
  right: -4px;
  bottom: -22px;
  left: -4px;
}

.profile-badges:active {
  opacity: 0.72;
  transform: scale(0.96);
}

.profile-account-id-copy {
  cursor: pointer;
  transition: opacity 120ms var(--ctxa-ease), transform 120ms var(--ctxa-ease);
}

/* Extend upward, away from the badge pill hit area below. */
.profile-account-id-copy::after {
  content: '';
  position: absolute;
  top: -22px;
  right: -11px;
  bottom: -2px;
  left: -11px;
}

.profile-account-id-copy:active {
  opacity: 0.72;
  transform: scale(0.94);
}

/* #ifdef H5 */
.profile-account-id-copy:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}
/* #endif */

.profile-page-content {
  padding-bottom: var(--ctxa-space-8);
}

.wordbook-switch {
  cursor: pointer;
  transition: transform 160ms var(--ctxa-ease);
}

.wordbook-switch:active {
  transform: scale(0.98);
}

.profile-setting-button {
  cursor: pointer;
}

.profile-setting-row {
  box-sizing: border-box;
  height: 56px;
}

.profile-setting-button {
  margin: 0;
  border-radius: 0;
  line-height: normal;
}

/* A list row: pressing tints the whole row and nothing moves, so the tint fills the row edge to
   edge and the rounded group clips it at its corners. */
.profile-setting-button--pressed {
  background: var(--ctxa-surface-muted);
}

.about-contact-link {
  margin-top: 0;
  margin-bottom: 0;
  border-radius: 0;
}

.about-contact-link::after {
  border: 0;
}

.about-contact-link:active,
.privacy-link:active {
  opacity: 0.6;
}

.profile-setting-button::after {
  border: 0;
}

/* #ifdef H5 */
.wordbook-switch:focus-visible,
.profile-setting-button:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}
/* #endif */

.profile-buddy {
  cursor: pointer;
  transition: opacity 120ms var(--ctxa-ease);
}

.profile-buddy:active {
  opacity: 0.72;
}

/* #ifdef H5 */
.profile-buddy:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

.wordbook-switch:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}

.profile-wordbook-card:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}
/* #endif */

.profile-wordbook-card {
  cursor: pointer;
  transition: transform 160ms var(--ctxa-ease);
}

.profile-wordbook-card--pressed {
  transform: scale(0.985);
}

.profile-member-row {
  transition: transform 160ms var(--ctxa-ease);
}

.profile-member-row--pressed {
  transform: scale(0.985);
}

.wordbook-switch {
  cursor: pointer;
}

.profile-skeleton {
  background: linear-gradient(
    90deg,
    var(--ctxa-surface-strong) 0%,
    var(--ctxa-shimmer) 50%,
    var(--ctxa-surface-strong) 100%
  );
  background-size: 200% 100%;
  animation: profile-skeleton-shimmer 1.4s ease-in-out infinite;
}

.profile-resource-image {
  transition: opacity 200ms ease;
}

.profile-content-reveal {
  animation: profile-content-reveal 200ms ease both;
}

.profile-page-paused .profile-skeleton,
.profile-page-paused .profile-content-reveal {
  animation-play-state: paused;
}

@keyframes profile-content-reveal {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .profile-skeleton,
  .profile-content-reveal {
    animation: none;
  }

  .profile-resource-image,
  .profile-badges,
  .profile-account-id-copy {
    transition: none;
  }
}

@keyframes profile-skeleton-shimmer {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
</style>
