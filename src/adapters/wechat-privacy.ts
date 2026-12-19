/** Privacy authorization remains owned by the WeChat host, not a local checkbox. */
export interface WechatPrivacyAdapter {
  canAutoLogin: () => Promise<boolean>
  authorize: () => Promise<void>
  openContract: () => Promise<void>
}

export class WechatPrivacyError extends Error {
  readonly kind = 'validation' as const
  readonly code = 'PRIVACY_AUTHORIZATION_REQUIRED'

  constructor(message = '请阅读并同意隐私保护指引后登录。') {
    super(message)
    this.name = 'WechatPrivacyError'
  }
}

export function createWechatPrivacyAdapter(): WechatPrivacyAdapter {
  return {
    canAutoLogin() {
      return new Promise((resolve) => {
        if (typeof wx === 'undefined' || typeof wx.getPrivacySetting !== 'function') {
          resolve(false)
          return
        }
        wx.getPrivacySetting({ success: result => resolve(!result.needAuthorization), fail: () => resolve(false) })
      })
    },
    authorize() {
      return new Promise((resolve, reject) => {
        if (typeof wx === 'undefined' || typeof wx.requirePrivacyAuthorize !== 'function') {
          reject(new WechatPrivacyError('当前微信版本暂不支持隐私授权，请更新微信后重试。'))
          return
        }
        // Without a custom listener WeChat presents its official authorization dialog.
        wx.requirePrivacyAuthorize({ success: () => resolve(), fail: () => reject(new WechatPrivacyError()) })
      })
    },
    openContract() {
      return new Promise((resolve, reject) => {
        if (typeof wx === 'undefined' || typeof wx.openPrivacyContract !== 'function') {
          reject(new WechatPrivacyError('暂时无法打开隐私保护指引，请稍后重试。'))
          return
        }
        wx.openPrivacyContract({ success: () => resolve(), fail: () => reject(new WechatPrivacyError('暂时无法打开隐私保护指引，请稍后重试。')) })
      })
    },
  }
}
