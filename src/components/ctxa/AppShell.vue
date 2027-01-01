<script setup lang="ts">
import type { PrimaryNavId } from '@/types/navigation'
import { syncHostTheme } from '@/adapters/theme'
import { useBadgeCelebrationHost } from '@/composables/useBadgeCelebrations'
import { provideNativeTabBar } from '@/composables/useNativeTabBar'
import { useSessionShortcut } from '@/composables/useSessionShortcut'
import { useUserAgreementConsent } from '@/composables/useUserAgreementConsent'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { afterBrandIntro } from '@/services/brand-intro'
import { CONSENT_CARD_FONT_WAIT_MS } from '@/services/brand-intro-hold'
import { checkFirstRunEntry, isFirstRunDeciding, isFirstRunFailed, isFirstRunReading, releaseFirstRunGate } from '@/services/first-run-entry'
import { fontReadiness } from '@/services/font-readiness'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'
import { usePreferenceStore } from '@/stores/preferences'

const props = defineProps<{
  activeNav?: PrimaryNavId
  header?: boolean
  back?: boolean
  headerScrolled?: boolean
  brandIntroEnabled?: boolean
  /** Keep other celebration prompts off the onboarding surface. */
  badgeCelebrationsBlocked?: boolean
  /** The User Agreement page itself stays readable while consent is pending. */
  agreementGateExempt?: boolean
}>()

const preferences = usePreferenceStore()
const account = useAccountStore()
const sessionChecking = computed(() => account.sessionConfirmation.value === 'checking')
const sessionUnavailable = computed(() => account.sessionConfirmation.value === 'unavailable')
const sessionExpired = computed(() => account.sessionConfirmation.value === 'expired')
// Primary pages also wait for the first-run decision, so onboarding never replaces a page in use.
const firstRunDeciding = computed(() => Boolean(props.activeNav) && isFirstRunDeciding(account.currentAccount.value?.id))
// An unread decision does not mean no questionnaire: the gate stays and offers a retry.
const firstRunFailed = computed(() => Boolean(props.activeNav) && isFirstRunFailed(account.currentAccount.value?.id))
// Nothing is usable before the current User Agreement is accepted (ADR 0041); primary pages also
// wait while it is being checked, so content does not flash before the dialog.
const consent = useUserAgreementConsent({ exempt: () => Boolean(props.agreementGateExempt) })
// The consent card covers the cold-start intro, so it also waits for the runtime fonts; otherwise a
// first launch shows its text switching typeface. The wait is capped and never outlives the intro.
const consentFontsReady = ref(true)
// #ifdef MP-WEIXIN
consentFontsReady.value = false
onUnmounted(fontReadiness.whenSettled(() => consentFontsReady.value = true, CONSENT_CARD_FONT_WAIT_MS))
afterBrandIntro(() => consentFontsReady.value = true)
// #endif
const consentOpen = computed(() => consent.required.value && consentFontsReady.value)
const agreementChecking = computed(() => Boolean(props.activeNav) && consent.checking.value)
const sessionBlocked = computed(() => sessionChecking.value || sessionUnavailable.value || consent.required.value || agreementChecking.value || firstRunDeciding.value || firstRunFailed.value)
// The cold-start brand intro holds while these are still being read, so it is the loading state.
// Only reads and the consent card's font wait count: a decided first-run navigation itself waits for
// the intro to end, and a failure must show at once.
const introWaiting = computed(() => sessionChecking.value || agreementChecking.value || (consent.required.value && !consentOpen.value) || (Boolean(props.activeNav) && isFirstRunReading(account.currentAccount.value?.id)))
const visible = ref(false)
const badgeHost = useBadgeCelebrationHost(() => sessionBlocked.value || Boolean(props.badgeCelebrationsBlocked))

function openChecklist() {
  const accountId = account.currentAccount.value?.id
  if (!visible.value || !props.activeNav || account.sessionConfirmation.value !== 'confirmed' || !accountId)
    return
  if (consent.required.value || consent.checking.value)
    return
  // The single entry trigger: onboarding, the first wordbook choice, or nothing. Asking again also
  // retries a failed read, and on a later show only re-reads the decision from loaded data.
  checkFirstRunEntry(accountId)
}

// The account could not be confirmed (network, timeout, server error, or the automatic sign-in).
// Retrying runs the same confirmation as returning to the foreground, without its cooldown.
const sessionRetrying = ref(false)
function retrySession() {
  if (sessionRetrying.value)
    return
  sessionRetrying.value = true
  bootstrapApplication({ force: true })
    .catch(() => {
      if (account.sessionConfirmation.value === 'unavailable')
        showToast('仍然无法连接，请检查网络后重试', 'error')
    })
    .finally(() => sessionRetrying.value = false)
}

function retryGate() {
  if (sessionUnavailable.value)
    retrySession()
  else
    openChecklist()
}

onShow(() => {
  visible.value = true
  // Shown again, so a first-run page it opened has closed.
  const accountId = account.currentAccount.value?.id
  if (props.activeNav && accountId)
    releaseFirstRunGate(accountId)
  openChecklist()
})
onHide(() => visible.value = false)
watch(() => [account.sessionConfirmation.value, account.currentAccount.value?.id, account.userAgreement.value.status], openChecklist)
const shortcut = useSessionShortcut(Boolean(props.activeNav), props.activeNav === 'learn')
provideNativeTabBar(props.activeNav, sessionBlocked, props.activeNav ? shortcut : undefined)
const themeClass = computed(() => `ctxa-theme-${preferences.resolvedTheme.value}`)
const introEnabled = computed(() => {
  let enabled = Boolean(props.brandIntroEnabled)

  // #ifdef MP-WEIXIN
  // The agreement page opens from the consent card while the intro still holds on the page below.
  enabled = !props.agreementGateExempt
  // #endif

  return enabled
})

// #ifdef MP-WEIXIN
let redirectingExpiredSession = false

function redirectExpiredSession() {
  if (!sessionExpired.value || props.activeNav === 'profile' || redirectingExpiredSession)
    return

  redirectingExpiredSession = true
  uni.switchTab({
    url: '/pages/profile/index',
    success: () => redirectingExpiredSession = false,
    fail: () => {
      uni.reLaunch({
        url: '/pages/profile/index',
        complete: () => redirectingExpiredSession = false,
      })
    },
  })
}

watch(sessionExpired, redirectExpiredSession, { immediate: true, flush: 'sync' })
// #endif

function getInitialChromeStyle(): Record<string, string> {
  let style: Record<string, string> = {}

  // #ifdef MP-WEIXIN
  const menuRect = wx.getMenuButtonBoundingClientRect()
  const windowInfo = wx.getWindowInfo()
  const headerContentGap = 6
  const sideWidth = Math.max(72, windowInfo.windowWidth - menuRect.left + 8)

  style = {
    '--ctxa-app-header-top': `${menuRect.top}px`,
    '--ctxa-app-header-bar-height': `${menuRect.height}px`,
    '--ctxa-app-header-side-width': `${sideWidth}px`,
    '--ctxa-app-header-space': `${menuRect.bottom + headerContentGap}px`,
  }
  // #endif

  return style
}

const chromeStyle = ref(getInitialChromeStyle())

// #ifdef MP-WEIXIN
function syncChromeColors() {
  syncHostTheme(preferences.resolvedTheme.value)
}

// Host chrome is page-specific and can reset when entering a new route.
onShow(() => {
  syncChromeColors()
  redirectExpiredSession()
})

// iOS overscroll exposes the host window, which keeps the WeChat theme color until this page sets
// it. A newly opened page shows before this component exists, and a call at ready alone does not
// always apply on device, so it is repeated once shortly after.
let lateChromeSync: ReturnType<typeof setTimeout> | undefined
onReady(() => {
  syncChromeColors()
  lateChromeSync = setTimeout(syncChromeColors, 600)
})
onUnmounted(() => clearTimeout(lateChromeSync))
watch(preferences.resolvedTheme, syncChromeColors, { immediate: true })
// #endif

function handleBack() {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/index' }),
  })
}
</script>

<template>
  <view class="ctxa-viewport" :class="themeClass">
    <view class="ctxa-stage" :style="chromeStyle">
      <CtxaAppHeader
        v-if="!sessionBlocked && (props.activeNav || props.header)"
        :back="props.back"
        :scrolled="props.headerScrolled"
        @back="handleBack"
      />
      <view
        v-if="sessionBlocked"
        class="ctxa-session-gate"
        :role="sessionUnavailable || firstRunFailed ? 'alert' : 'status'"
      >
        <text v-if="!consent.required.value" class="ctxa-session-gate__message">
          {{ sessionUnavailable || firstRunFailed ? '暂时无法加载学习内容，请稍后再试' : '正在加载学习内容…' }}
        </text>
        <view v-if="sessionUnavailable || firstRunFailed" class="ctxa-session-gate__action">
          <CtxaButton :loading="sessionRetrying" :disabled="sessionRetrying" @click="retryGate">
            重新载入
          </CtxaButton>
        </view>
      </view>
      <view
        v-else
        class="ctxa-stage__content"
        :class="{
          'ctxa-stage__content--header': props.activeNav || props.header,
          'ctxa-stage__content--primary': props.activeNav,
        }"
      >
        <slot />
      </view>
      <!-- #ifndef MP-WEIXIN -->
      <CtxaBottomNav v-if="props.activeNav && !sessionBlocked" :active="props.activeNav" :resumable="shortcut.available.value" :resume-pending="shortcut.pending.value" :busy="shortcut.busy.value" :resume-label="shortcut.label.value" @resume="shortcut.resume" />
      <!-- #endif -->
      <CtxaAgreementConsentDialog
        :open="consentOpen"
        :kind="consent.kind.value"
        :needs-privacy="consent.needsPrivacy.value"
        :submitting="consent.submitting.value"
        :declining="consent.declining.value"
        :error="consent.error.value"
        @agree="consent.agree"
        @decline="consent.decline"
        @read-agreement="consent.readAgreement"
        @read-privacy="consent.readPrivacy"
      />
      <CtxaToast />
      <CtxaBadgeAwardDialog
        :open="badgeHost.open.value"
        :badges="badgeHost.items.value"
        :account-id="badgeHost.state.value.accountId"
        @close="badgeHost.dismiss"
      />
    </view>
    <CtxaBrandIntro :enabled="introEnabled" :waiting="introWaiting" :parked="consentOpen" />
  </view>
</template>

<style scoped>
.ctxa-viewport {
  min-height: 100vh;
  background: var(--ctxa-canvas);
}

.ctxa-stage {
  --ctxa-app-header-top: calc(10px + env(safe-area-inset-top));
  --ctxa-app-header-bar-height: var(--ctxa-header-bar-height);
  --ctxa-app-header-side-width: var(--ctxa-header-side-width);
  --ctxa-app-header-space: calc(var(--ctxa-header-space) + env(safe-area-inset-top));

  position: relative;
  min-height: 100vh;
  overflow: hidden;
  background: var(--ctxa-canvas);
}

.ctxa-stage__content {
  min-height: inherit;
}

.ctxa-stage__content--header {
  display: flex;
  min-height: inherit;
  flex-direction: column;
  padding-top: var(--ctxa-app-header-space);
}

.ctxa-stage__content--primary {
  /* #ifdef MP-WEIXIN */
  padding-bottom: calc(var(--ctxa-primary-nav-space) + env(safe-area-inset-bottom));
  /* #endif */
  /* #ifndef MP-WEIXIN */
  padding-bottom: calc(var(--ctxa-primary-nav-space) + env(safe-area-inset-bottom));
  /* #endif */
}

.ctxa-session-gate {
  box-sizing: border-box;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px;
  text-align: center;
}

.ctxa-session-gate__message {
  max-width: 280px;
  color: var(--ctxa-ink-secondary);
  font-size: 16px;
  line-height: 1.65;
}

.ctxa-session-gate__action {
  width: 100%;
  max-width: 280px;
  margin-top: 24px;
}

/* #ifdef H5 */
.ctxa-viewport {
  min-height: 100dvh;
  padding: 20px 0;
  background: var(--ctxa-canvas-outside);
}

.ctxa-stage {
  width: min(100%, 440px);
  min-height: calc(100dvh - 40px);
  margin: 0 auto;
  border: 1px solid var(--ctxa-stage-border);
  border-radius: var(--ctxa-radius-xl);
  box-shadow: var(--ctxa-shadow-stage);
}

@media (max-width: 480px) {
  .ctxa-viewport {
    padding: 0;
  }

  .ctxa-stage {
    min-height: 100dvh;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
}
/* #endif */
</style>
