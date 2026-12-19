import { normalizeWechatLoginCode } from '@/domain/account'

export const ACCOUNT_FIXTURE_WECHAT_CODE = 'fixture-wechat-login-code'

export interface WechatLoginCodeProvider {
  getCode: () => Promise<string>
}

export interface UniWechatLoginResult {
  code?: string
  errMsg?: string
}

export interface UniWechatLoginFailure {
  errMsg?: string
}

export type UniWechatLoginInvoker = (options: {
  provider: 'weixin'
  onlyAuthorize: true
  timeout: number
  success: (result: UniWechatLoginResult) => void
  fail: (result: UniWechatLoginFailure) => void
}) => unknown

export class WechatLoginCodeError extends Error {
  readonly kind = 'wechat-login' as const

  constructor(message: string) {
    super(message)
    this.name = 'WechatLoginCodeError'
  }
}

function defaultUniLogin(options: Parameters<UniWechatLoginInvoker>[0]) {
  return uni.login(options as UniNamespace.LoginOptions)
}

export function createUniWechatLoginCodeProvider(
  login: UniWechatLoginInvoker = defaultUniLogin,
): WechatLoginCodeProvider {
  return {
    getCode() {
      return new Promise<string>((resolve, reject) => {
        login({
          provider: 'weixin',
          onlyAuthorize: true,
          timeout: 10_000,
          success(result) {
            const code = normalizeWechatLoginCode(result.code ?? '')
            if (!code) {
              reject(new WechatLoginCodeError('微信未返回有效的登录凭证，请重试。'))
              return
            }
            resolve(code)
          },
          fail() {
            reject(new WechatLoginCodeError('微信登录未完成，请重试。'))
          },
        })
      })
    },
  }
}

/** Explicit local-only provider; it never invokes WeChat or a remote service. */
export function createFixtureWechatLoginCodeProvider(): WechatLoginCodeProvider {
  return {
    async getCode() {
      return ACCOUNT_FIXTURE_WECHAT_CODE
    },
  }
}
