export type WechatEnvironmentVersion = 'develop' | 'trial' | 'release'

interface WechatAccountInfo {
  miniProgram?: { envVersion?: string }
}

/** Never guess an API environment when the host cannot identify this build. */
export function readWechatEnvironmentVersion(
  getAccountInfo: () => WechatAccountInfo = () => wx.getAccountInfoSync(),
): WechatEnvironmentVersion {
  const version = getAccountInfo().miniProgram?.envVersion
  if (version === 'develop' || version === 'trial' || version === 'release')
    return version
  throw new Error('Unable to determine the WeChat Mini Program environment.')
}
