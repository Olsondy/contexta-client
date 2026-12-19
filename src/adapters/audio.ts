export async function createAudioPlayer() {
  // #ifdef MP-WEIXIN
  await new Promise<void>((resolve, reject) => {
    wx.setInnerAudioOption({
      obeyMuteSwitch: false,
      success: () => resolve(),
      fail: error => reject(error),
    })
  })
  // #endif
  return uni.createInnerAudioContext()
}
