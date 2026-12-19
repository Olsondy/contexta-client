import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useWechatLogin } from '../src/composables/useWechatLogin'
import { createFixtureAccountRepository, FIXTURE_USER_AGREEMENT } from '../src/repositories/account'

function setup(needsPrivacy = true) {
  const repository = createFixtureAccountRepository()
  const privacyRequired = ref(needsPrivacy)
  const account = {
    initialize: vi.fn(async () => {}),
    canAutoLogin: vi.fn(async () => !privacyRequired.value),
    privacyRequired,
    loginWithWechat: vi.fn(async () => {
      privacyRequired.value = false
      const result = await repository.loginWithWechat('fixture-code')
      if (result.type !== 'session')
        throw new Error('Expected a fixture session')
      return result.session
    }),
    loadUserAgreement: vi.fn(async () => FIXTURE_USER_AGREEMENT),
  }
  const activateLearning = vi.fn(async () => {})
  const onLoggedIn = vi.fn(async () => {})
  const login = useWechatLogin({ account, activateLearning, onLoggedIn })
  return { login, account, activateLearning, onLoggedIn }
}

describe('in-page WeChat login', () => {
  it('opens without logging in and requires an explicit unchecked consent choice', async () => {
    const { login, account } = setup()
    await login.show()
    expect(login.open.value).toBe(true)
    expect(login.needsPrivacy.value).toBe(true)
    expect(login.agreed.value).toBe(false)
    await login.submit()
    expect(account.loginWithWechat).not.toHaveBeenCalled()
    login.close()
    expect(account.loginWithWechat).not.toHaveBeenCalled()
  })

  it('keeps the sheet and consent choice after failure, then refreshes the same surface after retry', async () => {
    const { login, account, activateLearning, onLoggedIn } = setup()
    account.loginWithWechat.mockRejectedValueOnce({ kind: 'network', message: 'private host detail' })
    await login.show()
    login.agreed.value = true
    await login.submit()
    expect(login.open.value).toBe(true)
    expect(login.agreed.value).toBe(true)
    expect(login.error.value).toContain('登录未完成')
    expect(login.error.value).not.toContain('private host detail')
    expect(activateLearning).not.toHaveBeenCalled()
    expect(onLoggedIn).not.toHaveBeenCalled()

    await login.submit()
    expect(account.loginWithWechat).toHaveBeenLastCalledWith({ explicit: true, acceptedUserAgreementVersion: FIXTURE_USER_AGREEMENT.version })
    expect(login.open.value).toBe(false)
    expect(activateLearning).toHaveBeenCalledOnce()
    expect(onLoggedIn).toHaveBeenCalledOnce()
  })

  it('keeps the visible agreement checkbox after platform consent is complete', async () => {
    const { login, account } = setup(false)
    await login.show()
    expect(login.needsPrivacy.value).toBe(false)
    await login.submit()
    expect(account.loginWithWechat).not.toHaveBeenCalled()
    login.agreed.value = true
    await login.submit()
    expect(account.loginWithWechat).toHaveBeenCalledOnce()
  })

  it('does not submit or update a dismissed sheet while checking consent', async () => {
    const { login, account } = setup()
    let finishCheck: (allowed: boolean) => void = () => {}
    account.canAutoLogin.mockImplementationOnce(() => new Promise(resolve => finishCheck = resolve))
    const showing = login.show()
    await Promise.resolve()
    await login.submit()
    expect(account.loginWithWechat).not.toHaveBeenCalled()
    login.close()
    finishCheck(false)
    await showing
    expect(login.open.value).toBe(false)
    expect(login.ready.value).toBe(false)
  })

  it('sends the ticked agreement version, or nothing when it could not be read', async () => {
    const { login, account } = setup(false)
    await login.show()
    login.agreed.value = true
    await login.submit()
    expect(account.loginWithWechat).toHaveBeenLastCalledWith({
      explicit: true,
      acceptedUserAgreementVersion: FIXTURE_USER_AGREEMENT.version,
    })

    account.loadUserAgreement.mockRejectedValueOnce(new Error('offline'))
    await login.show()
    login.agreed.value = true
    await login.submit()
    expect(account.loginWithWechat).toHaveBeenLastCalledWith({ explicit: true })
  })
})
