/**
 * Closes the mini program after the learner declines the User Agreement (ADR 0041). WeChat only
 * honours it from a tap. H5 is out of scope, so it resolves `false` and the dialog stays.
 */
export function exitMiniProgram(): Promise<boolean> {
  return new Promise((resolve) => {
    let exited = false
    // #ifdef MP-WEIXIN
    exited = true
    wx.exitMiniProgram({
      success: () => resolve(true),
      fail: () => resolve(false),
    })
    // #endif
    if (!exited)
      resolve(false)
  })
}
