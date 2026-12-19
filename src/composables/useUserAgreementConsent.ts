import type { useAccountStore } from '@/stores/account'
import { computed, ref } from 'vue'
import { exitMiniProgram } from '@/adapters/app-exit'
import { getAccountOperationMessage } from '@/domain/account'
import { UserAgreementOutdatedError } from '@/repositories/account'
import { useAccountStore as getAccountStore } from '@/stores/account'

type ConsentAccount = Pick<
  ReturnType<typeof useAccountStore>,
  'userAgreement' | 'acceptUserAgreement' | 'openPrivacyContract' | 'privacyRequired' | 'requestPrivacyAuthorization'
>

export const USER_AGREEMENT_PAGE = '/pages/agreement/index'

/** Drives the blocking User Agreement dialog shown by the page shell (ADR 0041). */
export function useUserAgreementConsent(options: {
  exempt?: () => boolean
  account?: ConsentAccount
  exit?: () => Promise<boolean>
  navigate?: (url: string) => void
} = {}) {
  const account = options.account ?? getAccountStore()
  const exit = options.exit ?? exitMiniProgram
  const navigate = options.navigate ?? ((url: string) => uni.navigateTo({ url }))
  const submitting = ref(false)
  const declining = ref(false)
  const error = ref('')

  const gate = computed(() => account.userAgreement.value)
  const required = computed(() => !options.exempt?.() && gate.value.status === 'required')
  const checking = computed(() => !options.exempt?.() && gate.value.status === 'checking')
  const kind = computed(() => gate.value.status === 'required' ? gate.value.kind : 'first')
  const needsPrivacy = computed(() => account.privacyRequired.value)

  async function agree() {
    if (submitting.value || declining.value)
      return
    submitting.value = true
    error.value = ''
    try {
      // After the host agreement button WeChat has recorded consent; this only clears the flag.
      if (needsPrivacy.value)
        await account.requestPrivacyAuthorization()
      await account.acceptUserAgreement()
    }
    catch (failure) {
      error.value = failure instanceof UserAgreementOutdatedError
        ? '协议刚刚更新，请阅读最新版本后再确认。'
        : getAccountOperationMessage(failure, '没有保存成功，请检查网络后重试。')
    }
    finally {
      submitting.value = false
    }
  }

  async function decline() {
    if (submitting.value || declining.value)
      return
    declining.value = true
    error.value = ''
    try {
      if (!await exit())
        error.value = '同意用户服务协议后才能继续使用。'
    }
    finally {
      declining.value = false
    }
  }

  function readAgreement() {
    navigate(USER_AGREEMENT_PAGE)
  }

  async function readPrivacy() {
    try {
      await account.openPrivacyContract()
    }
    catch {
      error.value = '暂时无法打开隐私保护指引，请稍后重试。'
    }
  }

  return { required, checking, kind, needsPrivacy, submitting, declining, error, agree, decline, readAgreement, readPrivacy }
}
