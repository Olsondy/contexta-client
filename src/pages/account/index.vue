<script setup lang="ts">
import { onLoad, onPageScroll, onShow } from '@dcloudio/uni-app'
import { computed, ref, watch } from 'vue'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { usePageEntranceMotion } from '@/composables/usePageEntranceMotion'
import { useLearningData } from '@/data/learning'
import { getAccountOperationMessage } from '@/domain/account'
import { describeAccountLevel, isLevelShown } from '@/domain/account-level'
import { describeEntitlements, describeMembership } from '@/domain/entitlements'
import { describeBadgeGallery } from '@/domain/growth-badges'
import { hasPaidWordbook } from '@/domain/wordbook-access'
import { getAccountAvatarFallbackUrl } from '@/services/account-avatar-fallback'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { openMembershipPurchase } from '@/services/wordbook-unlock'
import { useAccountStore } from '@/stores/account'
import { usePreferenceStore } from '@/stores/preferences'

// 我的档案 (ADR 0025): the signed-in account's profile rows, growth records and account actions. 我的
// opens it from the account row; the H5 QQ OAuth callback still lands here when authorisation fails.
// The avatar row (ADR 0032) exists only in the mini program, the one place the Server accepts uploads.

definePage({ layout: false, style: { navigationBarTitleText: '我的档案' } })

const pageCanvasStyle = usePageCanvas()

interface NicknameInputEvent {
  detail: { value?: string }
}

interface PhoneNumberEvent {
  detail: {
    code?: string
    errMsg?: string
    errno?: number
  }
}

const account = useAccountStore()
const preferences = usePreferenceStore()
const { pageEntering } = usePageEntranceMotion()
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))
const isWechatAccount = computed(() => account.currentAccount.value?.provider === 'wechat')
let avatarUploadSupported = false
// #ifdef MP-WEIXIN
avatarUploadSupported = true
// #endif
const avatarRowShown = computed(() => avatarUploadSupported && isWechatAccount.value)
const avatarFallbackUrl = computed(() => (
  getAccountAvatarFallbackUrl(preferences.resolvedTheme.value === 'light' ? 'light' : 'dark')
))
const avatarRowUrl = computed(() => (
  account.currentAccount.value?.avatarUrl ?? avatarFallbackUrl.value
))
const avatarUploading = ref(false)
const isClosurePending = computed(() => account.currentAccount.value?.status === 'closurePending')
const maskedPhone = computed(() => account.currentAccount.value?.maskedPhone ?? '')
const nicknameSheetOpen = ref(false)
const nicknameDraft = ref('')
const nicknameSaving = ref(false)
const nicknameFocus = ref(false)
let nicknameConsentAsking = false

/**
 * Follows the official WeChat nickname demo: the nickname input never asks for privacy consent
 * itself, so touching it first calls requirePrivacyAuthorize (the official dialog) and focuses the
 * input once consent is given. Without consent WeChat does not offer the nickname.
 */
async function handleNicknameTouch() {
  if (nicknameFocus.value || nicknameSaving.value || nicknameConsentAsking)
    return
  nicknameConsentAsking = true
  const authorized = await account.requestPrivacyAuthorization().finally(() => nicknameConsentAsking = false)
  if (authorized)
    nicknameFocus.value = true
  else
    showToast('同意隐私保护指引后才能使用微信昵称', 'error')
}
const phoneAuthorizing = ref(false)
const operationBusy = ref(false)
const qqLoginBusy = ref(false)
const accountActionsLocked = computed(() => operationBusy.value || phoneAuthorizing.value || avatarUploading.value)
const confirmDialog = ref<{
  title: string
  description: string
  confirmText: string
  onConfirm?: () => void
} | null>(null)

// Growth records: XP and points from the Server's account overview. Unknown values show "—", never 0.
// Practice accumulation (streaks and the last seven days) lives in 我的's dialog (ADR 0028); badges have a dedicated gallery.
const learning = useLearningData()
const learningSnapshot = useLearningSnapshot(learning)
const growthOwnerAccountId = ref<string | null>(learningSnapshot.value.growthReady ? account.currentAccount.value?.id ?? null : null)
let growthGeneration = 0
const growthLoading = ref(false)
const growthError = ref('')
const growth = computed(() => (
  account.isAuthenticated.value && growthOwnerAccountId.value === account.currentAccount.value?.id
    ? learningSnapshot.value.growth
    : null
))
// Level and in-level progress come only from the Server's level report and the XP total.
const levelInfo = computed(() => {
  const current = growth.value
  return current && isLevelShown(current.level) ? describeAccountLevel(current.level, current.xpTotal) : null
})
const xpLabel = computed(() => {
  if (!growth.value)
    return '累计 XP 暂不可用'
  return levelInfo.value ? levelInfo.value.label : `累计 ${growth.value.xpTotal} XP，答题即可获得`
})
const badgeCount = computed(() => describeBadgeGallery(growth.value)?.filter(item => item.earned).length ?? null)

watch(() => account.currentAccount.value?.id, () => {
  growthGeneration++
  growthOwnerAccountId.value = null
  growthError.value = ''
  growthLoading.value = false
  if (account.isAuthenticated.value)
    void loadGrowthRecords()
}, { flush: 'sync' })

/** `force` re-confirms the session, so an explicit retry can recover from an unavailable one. */
async function loadGrowthRecords(options: { force?: boolean } = {}) {
  if (growthLoading.value)
    return
  growthLoading.value = true
  growthError.value = ''
  const version = growthGeneration
  try {
    await bootstrapApplication({ force: options.force })
    if (version !== growthGeneration)
      return
    const accountId = account.currentAccount.value?.id
    if (!accountId || !account.isAuthenticated.value)
      return
    // 我的 has read the catalog already; a page opened directly reads it for the membership row.
    if (!learningSnapshot.value.wordbooksReady)
      void learning.loadWordbooks().catch(() => {})
    await learning.loadGrowth()
      .then(() => {
        if (version === growthGeneration && account.currentAccount.value?.id === accountId)
          growthOwnerAccountId.value = accountId
      })
      .catch(() => {
        if (version === growthGeneration && account.currentAccount.value?.id === accountId)
          growthError.value = '成长记录暂时无法加载，请稍后重试。'
      })
  }
  catch {
    if (version === growthGeneration)
      growthError.value = '成长记录暂时无法加载，请稍后重试。'
  }
  finally {
    if (version === growthGeneration)
      growthLoading.value = false
  }
}

function openBuddies() {
  uni.navigateTo({ url: '/pages/buddies/index' })
}

function openBadges() {
  uni.navigateTo({ url: '/pages/badges/index' })
}

onLoad(async () => {
  await account.initialize()
})

// The membership row of 账户资料: undefined while unknown, then the membership or null (Client ADR 0043 §3).
const membershipRead = ref<{ accountId: string, value: ReturnType<typeof describeMembership> } | null>(null)
const membership = computed(() => (
  membershipRead.value && membershipRead.value.accountId === account.currentAccount.value?.id
    ? membershipRead.value.value
    : undefined
))
/** A member always sees the plan and its expiry; the way to open one needs a published paid wordbook. */
const showMembershipRow = computed(() => (
  Boolean(membership.value) || (membership.value === null && hasPaidWordbook(learningSnapshot.value.wordbooks))
))

function loadMembership() {
  const accountId = account.currentAccount.value?.id
  if (!accountId)
    return
  Promise.resolve()
    .then(() => learning.listEntitlements())
    .then((entitlements) => {
      if (account.currentAccount.value?.id === accountId)
        membershipRead.value = { accountId, value: describeMembership(entitlements, new Date()) }
    })
    .catch(() => {})
}

onShow(() => {
  void loadGrowthRecords()
  loadMembership()
})

/** Back to 我的; a page opened straight from the QQ callback or a link has nothing to go back to. */
function returnToProfile() {
  // H5 navigateBack always resolves, even when history leads out of the app.
  if (getCurrentPages().length <= 1) {
    uni.reLaunch({ url: '/pages/profile/index' })
    return
  }
  uni.navigateBack()
}

async function startQqOAuthLogin() {
  if (qqLoginBusy.value)
    return
  qqLoginBusy.value = true
  try {
    await account.startQqOAuth()
  }
  catch {
    showToast(account.error.value?.message ?? 'QQ 授权暂时无法启动', 'error')
  }
  finally {
    qqLoginBusy.value = false
  }
}

function openNicknameSheet() {
  if (accountActionsLocked.value)
    return
  nicknameFocus.value = false
  nicknameDraft.value = account.currentAccount.value?.displayName ?? ''
  nicknameSheetOpen.value = true
}

function closeNicknameSheet() {
  if (nicknameSaving.value)
    return
  // #ifdef MP-WEIXIN
  uni.hideKeyboard()
  // #endif
  nicknameFocus.value = false
  nicknameSheetOpen.value = false
}

function handleNicknameInput(event: NicknameInputEvent) {
  nicknameDraft.value = event.detail.value ?? ''
}

async function saveNickname(event: UniHelper.FormOnSubmitEvent) {
  // WeChat fills the nickname field without an input event, so the submitted value wins.
  const submitted = event.detail.value.nickname
  const displayName = typeof submitted === 'string' ? submitted.trim() : nicknameDraft.value.trim()
  if (!displayName) {
    showToast('请输入昵称', 'error')
    return
  }

  nicknameSaving.value = true
  try {
    await account.updateNickname(displayName)
    nicknameSaving.value = false
    closeNicknameSheet()
    showToast('昵称已保存', 'success')
  }
  catch {
    showToast(account.error.value?.message ?? '昵称没有保存，请重试', 'error')
  }
  finally {
    nicknameSaving.value = false
  }
}

// WeChat skips this callback when the learner cancels or the image fails its content check.
async function handleChooseAvatar(event: UniHelper.ButtonOnChooseavatarEvent) {
  // uni-helper leaves this event without a typed detail; WeChat sends { avatarUrl }.
  const avatarUrl = (event as { detail?: { avatarUrl?: unknown } }).detail?.avatarUrl
  const filePath = typeof avatarUrl === 'string' ? avatarUrl.trim() : ''
  if (!filePath || accountActionsLocked.value)
    return

  avatarUploading.value = true
  try {
    await account.uploadAvatar(filePath)
    showToast(account.isFixture ? '头像已更新（本地模拟）' : '头像已更新', 'success')
  }
  catch {
    showToast(account.error.value?.message ?? '头像没有更新，请重试', 'error')
  }
  finally {
    avatarUploading.value = false
  }
}

async function handleWechatPhone(event: PhoneNumberEvent) {
  const code = event.detail.code?.trim()
  if (!code) {
    if (event.detail.errno === 1400001)
      showToast('暂时无法绑定手机号，请稍后再试', 'error')
    return
  }

  const hadPhone = Boolean(maskedPhone.value)
  phoneAuthorizing.value = true
  try {
    await account.updatePhoneWithWechatCode(code)
    showToast(hadPhone ? '手机号已更换' : '手机号已绑定', 'success')
  }
  catch {
    showToast(account.error.value?.message ?? '手机号没有更新，请重试', 'error')
  }
  finally {
    phoneAuthorizing.value = false
  }
}

function closeConfirmDialog() {
  confirmDialog.value = null
}

function handleConfirmDialog() {
  const onConfirm = confirmDialog.value?.onConfirm
  closeConfirmDialog()
  onConfirm?.()
}

async function runAccountOperation(operation: () => Promise<void>, successMessage?: string) {
  if (accountActionsLocked.value)
    return
  operationBusy.value = true
  try {
    await operation()
    if (successMessage)
      showToast(successMessage, 'success')
  }
  catch (error) {
    showToast(getAccountOperationMessage(error, '账户操作未完成，请稍后重试。'), 'error')
  }
  finally {
    operationBusy.value = false
  }
}

function confirmLogout() {
  if (accountActionsLocked.value)
    return
  confirmDialog.value = {
    title: '退出当前账户？',
    description: '退出后，本机设置会保留；再次查看学习记录需要重新登录。',
    confirmText: '退出登录',
    onConfirm: () => void runAccountOperation(async () => {
      await account.logout()
      returnToProfile()
    }, '已退出当前账户'),
  }
}

async function confirmClosureRequest() {
  if (accountActionsLocked.value)
    return
  // Entitlements still in force are voided at closure (Client ADR 0043 §3); without the list the
  // confirmation still opens.
  const entitlements = await learning.listEntitlements().catch(() => [])
  const rows = describeEntitlements(entitlements)
  const voided = rows.length
    ? `\n\n以下词本权益将在注销后作废：${rows.map(row => `${row.title}（${row.detail}）`).join('、')}`
    : ''
  confirmDialog.value = {
    title: '申请注销账户？',
    description: `提交后进入 7 天等待期，期间可以随时撤销。等待期结束后，账户与学习记录将被永久删除。${voided}`,
    confirmText: '申请注销',
    onConfirm: () => void runAccountOperation(async () => {
      const request = await account.createClosureRequest()
      if (request)
        showToast('注销申请已提交', 'success')
    }),
  }
}

function confirmCancelClosure() {
  if (accountActionsLocked.value)
    return
  confirmDialog.value = {
    title: '撤销注销申请？',
    description: '重新认证后，账户将恢复正常使用。',
    confirmText: '撤销注销',
    onConfirm: () => void runAccountOperation(async () => {
      if (!account.closureAction.value)
        await account.reauthenticateForClosure()
      if (account.closureAction.value)
        await account.cancelClosureRequest()
    }, '注销申请已撤销'),
  }
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell back header :header-scrolled="headerScrolled">
    <view
      class="w-full flex flex-col gap-ctxa-4 px-ctxa-4 pb-ctxa-8 text-ctxa-ink"
      data-page-motion
      :data-animation-controller="pageEntering ? 'true' : 'false'"
    >
      <view data-animate style="--stagger: 0">
        <CtxaStatusTitle title="我的档案">
          <template v-if="levelInfo" #aside>
            <view class="flex flex-none items-baseline gap-ctxa-1 text-[13px] text-ctxa-ink-tertiary tabular-nums" role="text" :aria-label="`等级 ${levelInfo.level}`">
              <text aria-hidden="true">
                Lv
              </text>
              <text class="text-[23px] text-ctxa-ink font-700 leading-none" aria-hidden="true">
                {{ levelInfo.level }}
              </text>
            </view>
          </template>
        </CtxaStatusTitle>
      </view>

      <view v-if="!account.isAuthenticated.value" class="flex flex-col gap-ctxa-4 rounded-ctxa-lg bg-ctxa-surface p-ctxa-4" data-animate style="--stagger: 1">
        <!-- #ifdef MP-WEIXIN -->
        <text class="block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
          请在“我的”登录后查看账户资料。
        </text>
        <CtxaButton variant="secondary" @click="returnToProfile">
          返回我的
        </CtxaButton>
        <!-- #endif -->
        <!-- #ifdef H5 -->
        <text class="block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
          登录后才能使用词库、训练、收藏与学习统计。
        </text>
        <CtxaButton :loading="qqLoginBusy" @click="startQqOAuthLogin">
          QQ 授权登录
        </CtxaButton>
        <!-- #endif -->
      </view>

      <template v-else>
        <view class="overflow-hidden rounded-ctxa-lg bg-ctxa-surface" role="group" aria-label="账户资料" data-animate style="--stagger: 1">
          <!-- #ifdef MP-WEIXIN -->
          <!-- WeChat only offers its avatar picker through a host button, like the phone row below. -->
          <button
            v-if="avatarRowShown"
            class="archive-row archive-row--host min-h-[56px] w-full flex items-center justify-between gap-ctxa-3 border-0 bg-transparent px-ctxa-4 text-left"
            open-type="chooseAvatar"
            :disabled="accountActionsLocked"
            :aria-busy="avatarUploading ? 'true' : undefined"
            aria-label="头像，更换头像"
            @chooseavatar="handleChooseAvatar"
          >
            <text class="flex-none text-[15px] text-ctxa-ink leading-[1.45]">
              头像
            </text>
            <view class="min-w-0 flex items-center gap-ctxa-2 text-[14px] text-ctxa-ink-secondary">
              <text v-if="avatarUploading" class="whitespace-nowrap leading-[1.45]">
                上传中
              </text>
              <view class="h-[36px] w-[36px] flex flex-none items-center justify-center overflow-hidden rounded-ctxa-md bg-ctxa-surface-muted">
                <CtxaResourceImage :src="avatarRowUrl" :fallback="avatarFallbackUrl" :retryable="false" />
              </view>
              <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" />
            </view>
          </button>
          <!-- #endif -->

          <view
            class="archive-row min-h-[56px] flex items-center justify-between gap-ctxa-3 px-ctxa-4"
            :class="avatarRowShown ? 'border-0 border-t border-ctxa-line border-solid' : undefined"
            role="button"
            tabindex="0"
            :aria-disabled="accountActionsLocked ? 'true' : undefined"
            :aria-label="`昵称 ${account.currentAccount.value?.displayName ?? ''}，修改昵称`"
            @tap="openNicknameSheet"
          >
            <text class="flex-none text-[15px] text-ctxa-ink leading-[1.45]" aria-hidden="true">
              昵称
            </text>
            <view class="min-w-0 flex items-center gap-ctxa-1 text-[14px] text-ctxa-ink-secondary" aria-hidden="true">
              <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap leading-[1.45]">
                {{ account.currentAccount.value?.displayName }}
              </text>
              <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" />
            </view>
          </view>

          <!-- #ifdef MP-WEIXIN -->
          <!-- WeChat only hands out phone codes through its host button, the one allowed button row. -->
          <button
            v-if="isWechatAccount"
            class="archive-row archive-row--host min-h-[56px] w-full flex items-center justify-between gap-ctxa-3 border-0 border-t border-ctxa-line border-solid bg-transparent px-ctxa-4 text-left"
            open-type="getPhoneNumber"
            :disabled="accountActionsLocked"
            :aria-busy="phoneAuthorizing ? 'true' : undefined"
            :aria-label="maskedPhone ? `手机号 ${maskedPhone}，更换手机号` : '手机号未绑定，绑定手机号'"
            @getphonenumber="handleWechatPhone"
          >
            <text class="flex-none text-[15px] text-ctxa-ink leading-[1.45]">
              手机号
            </text>
            <view class="min-w-0 flex items-center gap-ctxa-1 text-[14px] text-ctxa-ink-secondary">
              <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap leading-[1.45] tabular-nums">
                {{ phoneAuthorizing ? '处理中' : maskedPhone ? `${maskedPhone} · 更换` : '未绑定 · 绑定' }}
              </text>
              <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" />
            </view>
          </button>
          <!-- #endif -->

          <view class="min-h-[56px] flex items-center justify-between gap-ctxa-3 border-0 border-t border-ctxa-line border-solid px-ctxa-4">
            <text class="flex-none text-[15px] text-ctxa-ink leading-[1.45]">
              账户 ID
            </text>
            <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[14px] text-ctxa-ink-secondary leading-[1.45] tabular-nums">
              {{ account.currentAccount.value?.id }}
            </text>
          </view>
          <view
            v-if="showMembershipRow"
            class="archive-row min-h-[56px] flex items-center justify-between gap-ctxa-3 border-0 border-t border-ctxa-line border-solid px-ctxa-4"
            role="button"
            tabindex="0"
            :aria-label="membership ? `${membership.name}，${membership.term}，续费会员` : '会员未开通，开通会员'"
            @tap="openMembershipPurchase"
          >
            <text class="flex-none text-[15px] text-ctxa-ink leading-[1.45]" aria-hidden="true">
              会员
            </text>
            <view class="min-w-0 flex items-center gap-[4px] text-[14px] text-ctxa-ink-secondary leading-[1.45]" aria-hidden="true">
              <view v-if="membership" class="i-hugeicons-crown h-[15px] w-[15px] flex-none text-ctxa-accent" />
              <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap tabular-nums">
                {{ membership ? `${membership.name} · ${membership.term}` : '未开通' }}
              </text>
              <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" />
            </view>
          </view>
        </view>

        <view class="flex flex-col gap-ctxa-4" data-animate style="--stagger: 1">
          <text class="px-ctxa-1 pt-ctxa-2 text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            成长记录
          </text>

          <view
            class="archive-row min-h-[56px] flex items-center justify-between gap-ctxa-3 rounded-ctxa-lg bg-ctxa-surface px-ctxa-4"
            role="button"
            tabindex="0"
            :aria-label="badgeCount === null ? '查看我的勋章' : `已获得 ${badgeCount} 枚勋章，查看我的勋章`"
            @tap="openBadges"
          >
            <text class="text-[15px] text-ctxa-ink font-700 leading-[1.45]">
              我的勋章
            </text>
            <view class="min-w-0 flex items-center gap-ctxa-1 text-[14px] text-ctxa-ink-secondary">
              <view v-if="!growth && !growthError" class="h-[14px] w-[36px] rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
              <text v-else class="ctxa-content-reveal tabular-nums">
                {{ badgeCount === null ? '—' : `${badgeCount} 枚` }}
              </text>
              <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
            </view>
          </view>

          <!-- XP and points: wide left, narrow right, three aligned rows split by a rule. -->
          <view class="archive-xp rounded-ctxa-lg bg-ctxa-surface py-[14px]">
            <view
              class="archive-xp__col min-w-0 px-ctxa-4"
              role="text"
              :aria-label="xpLabel"
            >
              <text class="text-[12px] text-ctxa-ink-tertiary" aria-hidden="true">
                累计 XP
              </text>
              <view class="min-w-0 flex items-baseline justify-between gap-ctxa-2" aria-hidden="true">
                <view v-if="!growth && !growthError" class="h-[30px] flex items-center" aria-hidden="true">
                  <view class="h-[22px] w-[70px] rounded-ctxa-xs bg-ctxa-surface-strong" />
                </view>
                <text v-else class="ctxa-content-reveal whitespace-nowrap text-[22px] text-ctxa-ink font-700 leading-[30px] tabular-nums">
                  {{ growth ? growth.xpTotal : '—' }}
                </text>
                <text v-if="levelInfo?.progress" class="whitespace-nowrap text-[12px] text-ctxa-ink-secondary tabular-nums">
                  {{ levelInfo.progress.earned }} / {{ levelInfo.progress.span }}
                </text>
              </view>
              <!-- The bar gives way to the text: numbers never wrap or truncate. -->
              <view v-if="levelInfo?.progress" class="min-w-0 flex items-center gap-ctxa-2" aria-hidden="true">
                <view class="h-[6px] min-w-[40px] flex-1 overflow-hidden rounded-ctxa-round bg-ctxa-surface-strong">
                  <view class="h-full rounded-ctxa-round bg-ctxa-accent" :style="{ width: `${Math.round(levelInfo.progress.ratio * 100)}%` }" />
                </view>
                <text class="flex-none whitespace-nowrap text-[12px] text-ctxa-ink-secondary tabular-nums">
                  再得 {{ levelInfo.progress.remaining }} 即可升级
                </text>
              </view>
              <view v-else-if="!growth && !growthError" class="h-[12px] w-[90%] self-center rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
              <text v-else-if="growth" class="whitespace-nowrap text-[12px] text-ctxa-ink-secondary" aria-hidden="true">
                {{ levelInfo?.maxed ? '已达最高等级' : '答题即可获得' }}
              </text>
              <text v-else class="text-[12px] text-ctxa-ink-secondary">
                暂不可用
              </text>
            </view>
            <view class="bg-ctxa-line" aria-hidden="true" />
            <view
              class="archive-row archive-xp__col pl-ctxa-4 pr-ctxa-5"
              role="button"
              tabindex="0"
              :aria-label="growth ? `积分余额 ${growth.pointsBalance}，兑换伙伴` : '积分余额暂不可用，兑换伙伴'"
              @tap="openBuddies"
            >
              <text class="text-[12px] text-ctxa-ink-tertiary" aria-hidden="true">
                积分余额
              </text>
              <view v-if="!growth && !growthError" class="h-[30px] flex items-center" aria-hidden="true">
                <view class="h-[22px] w-[52px] rounded-ctxa-xs bg-ctxa-surface-strong" />
              </view>
              <text v-else class="ctxa-content-reveal whitespace-nowrap text-[22px] text-ctxa-ink font-700 leading-[30px] tabular-nums" aria-hidden="true">
                {{ growth ? growth.pointsBalance : '—' }}
              </text>
              <view class="flex items-center gap-[2px] whitespace-nowrap text-[12px] text-ctxa-accent-strong font-700" aria-hidden="true">
                <text>兑换伙伴</text>
                <view class="i-hugeicons-arrow-right-01 h-[12px] w-[12px]" />
              </view>
            </view>
          </view>

          <view
            v-if="growthError && !growth"
            class="min-h-[44px] flex items-center justify-between gap-ctxa-3 px-ctxa-1"
            role="alert"
          >
            <text class="text-[14px] text-ctxa-ink-secondary leading-[1.5]">
              {{ growthError }}
            </text>
            <view
              class="archive-row min-h-[44px] flex flex-none items-center text-[14px] text-ctxa-accent-strong font-700"
              role="button"
              tabindex="0"
              @tap="loadGrowthRecords({ force: true })"
            >
              重新载入
            </view>
          </view>
        </view>

        <view class="flex flex-col gap-ctxa-4" data-animate style="--stagger: 2">
          <text class="px-ctxa-1 pt-ctxa-2 text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            账户操作
          </text>
          <view class="overflow-hidden rounded-ctxa-lg bg-ctxa-surface" role="group" aria-label="账户操作">
            <template v-if="isClosurePending">
              <view class="min-h-[56px] flex items-center justify-between gap-ctxa-3 px-ctxa-4">
                <text class="text-[15px] text-ctxa-ink font-700 leading-[1.45]">
                  账户注销中
                </text>
                <text class="text-[13px] text-ctxa-ink-secondary leading-[1.45]">
                  7 天等待期
                </text>
              </view>
              <view
                class="archive-row min-h-[56px] flex items-center justify-between gap-ctxa-3 border-0 border-t border-ctxa-line border-solid px-ctxa-4"
                role="button"
                tabindex="0"
                :aria-disabled="accountActionsLocked ? 'true' : undefined"
                @tap="confirmCancelClosure"
              >
                <text class="text-[15px] text-ctxa-accent-strong leading-[1.45]">
                  撤销注销申请
                </text>
                <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
              </view>
            </template>
            <template v-else>
              <view
                class="archive-row min-h-[56px] flex items-center justify-between gap-ctxa-3 px-ctxa-4"
                role="button"
                tabindex="0"
                :aria-disabled="accountActionsLocked ? 'true' : undefined"
                @tap="confirmLogout"
              >
                <text class="text-[15px] text-ctxa-ink leading-[1.45]">
                  退出当前账户
                </text>
                <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
              </view>
              <view
                class="archive-row min-h-[56px] flex items-center justify-between gap-ctxa-3 border-0 border-t border-ctxa-line border-solid px-ctxa-4"
                role="button"
                tabindex="0"
                :aria-disabled="accountActionsLocked ? 'true' : undefined"
                @tap="confirmClosureRequest"
              >
                <text class="text-[15px] text-ctxa-negative leading-[1.45]">
                  申请注销账户
                </text>
                <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
              </view>
            </template>
          </view>
        </view>
      </template>
    </view>

    <CtxaBottomSheet :open="nicknameSheetOpen" title="修改昵称" :drag-disabled="nicknameSaving" @close="closeNicknameSheet">
      <form class="pt-ctxa-2" @submit="saveNickname">
        <label class="min-h-[56px] flex items-center gap-ctxa-4 rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-4">
          <text class="w-[48px] flex-none text-[15px] text-ctxa-ink font-700 leading-[1.45]">
            昵称
          </text>
          <!-- #ifdef MP-WEIXIN -->
          <view class="min-w-0 flex flex-1" @touchstart.stop="handleNicknameTouch">
            <input
              class="min-w-0 flex-1 text-[16px] text-ctxa-ink"
              name="nickname"
              type="nickname"
              :focus="nicknameFocus"
              :value="nicknameDraft"
              :maxlength="32"
              placeholder="输入昵称"
              placeholder-class="archive-placeholder"
              :disabled="nicknameSaving"
              @input="handleNicknameInput"
              @blur="nicknameFocus = false"
            >
          </view>
          <!-- #endif -->
          <!-- #ifdef H5 -->
          <input
            class="min-w-0 flex-1 text-[16px] text-ctxa-ink"
            name="nickname"
            type="text"
            :value="nicknameDraft"
            :maxlength="32"
            placeholder="输入昵称"
            placeholder-class="archive-placeholder"
            :disabled="nicknameSaving"
            @input="handleNicknameInput"
          >
          <!-- #endif -->
        </label>
        <view class="pt-ctxa-4">
          <button
            class="archive-save min-h-[52px] w-full flex items-center justify-center border-0 rounded-ctxa-md bg-ctxa-action px-ctxa-4 text-[16px] text-ctxa-on-action font-700"
            form-type="submit"
            :disabled="nicknameSaving"
            :aria-busy="nicknameSaving ? 'true' : undefined"
          >
            {{ nicknameSaving ? '保存中' : '保存昵称' }}
          </button>
        </view>
      </form>
    </CtxaBottomSheet>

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
/* Wide left column, 1px rule, right column sized to its content; both keep three aligned rows. */
.archive-xp {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 1px auto;
}

.archive-xp__col {
  display: grid;
  grid-template-rows: 18px 30px 22px;
  align-items: center;
}

.archive-row,
.archive-save {
  cursor: pointer;
  transition: opacity 120ms var(--ctxa-ease);
}

.archive-row:active:not([aria-disabled='true']),
.archive-save:active:not([disabled]) {
  opacity: 0.72;
}

.archive-row[aria-disabled='true'] {
  opacity: 0.56;
}

/* Host buttons carry their own margin, radius, line height and border pseudo-element. */
.archive-row--host,
.archive-save {
  margin: 0;
  line-height: inherit;
}

.archive-row--host {
  border-radius: 0;
}

.archive-row--host[disabled] {
  /* WeChat's own disabled-button rule would otherwise paint a grey background. */
  background-color: transparent;
  opacity: 0.56;
}

.archive-save[disabled] {
  cursor: wait;
  opacity: 0.56;
}

:deep(.archive-placeholder) {
  color: var(--ctxa-ink-tertiary);
}

.archive-row--host::after,
.archive-save::after {
  display: none;
}

.archive-row:focus-visible,
.archive-save:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}
</style>
