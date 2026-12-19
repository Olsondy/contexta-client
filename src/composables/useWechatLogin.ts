import type { useAccountStore } from '@/stores/account'
import { ref } from 'vue'
import { getAccountOperationMessage } from '@/domain/account'
import { activateLearningForAuthenticatedAccount } from '@/services/application-bootstrap'
import { useAccountStore as getAccountStore } from '@/stores/account'

type LoginAccount = Pick<
  ReturnType<typeof useAccountStore>,
  'initialize' | 'canAutoLogin' | 'privacyRequired' | 'loginWithWechat' | 'loadUserAgreement'
>

export function useWechatLogin(options: {
  onLoggedIn: () => Promise<unknown>
  account?: LoginAccount
  activateLearning?: () => Promise<void>
}) {
  const account = options.account ?? getAccountStore()
  const activateLearning = options.activateLearning ?? activateLearningForAuthenticatedAccount
  const open = ref(false)
  const checking = ref(false)
  const ready = ref(false)
  const submitting = ref(false)
  const needsPrivacy = ref(false)
  const agreed = ref(false)
  const error = ref('')
  // The agreement version the learner ticks; sent with the login so they are not asked again.
  const agreementVersion = ref<string | null>(null)
  let presentation = 0

  async function show() {
    if (open.value)
      return
    open.value = true
    if (submitting.value)
      return
    const current = ++presentation
    checking.value = true
    ready.value = false
    agreed.value = false
    error.value = ''
    agreementVersion.value = null
    account.loadUserAgreement({ force: true })
      .then((agreement) => {
        if (current === presentation)
          agreementVersion.value = agreement.version
      })
      // Without a version the consent dialog asks after sign-in instead.
      .catch(() => {})
    try {
      await account.initialize()
      await account.canAutoLogin()
      if (current === presentation) {
        needsPrivacy.value = account.privacyRequired.value
        ready.value = true
      }
    }
    catch {
      if (current === presentation)
        error.value = '暂时无法确认登录状态，请关闭后重试。'
    }
    finally {
      if (current === presentation)
        checking.value = false
    }
  }

  function close() {
    open.value = false
    presentation++
    checking.value = false
  }

  async function submit() {
    if (!open.value || !ready.value || checking.value || submitting.value || !agreed.value)
      return
    submitting.value = true
    error.value = ''
    try {
      await account.loginWithWechat({
        explicit: true,
        ...(agreementVersion.value ? { acceptedUserAgreementVersion: agreementVersion.value } : {}),
      })
      needsPrivacy.value = false
      await activateLearning()
    }
    catch (failure) {
      needsPrivacy.value = account.privacyRequired.value
      error.value = getAccountOperationMessage(failure, '暂时无法连接服务，登录未完成，请重试。')
      return
    }
    finally {
      submitting.value = false
    }
    close()
    await options.onLoggedIn()
  }

  return { open, checking, ready, submitting, needsPrivacy, agreed, error, show, close, submit }
}
