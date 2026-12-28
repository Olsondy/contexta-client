/** What a vibration means to the learner; a tap itself never vibrates. */
export type HapticMeaning = 'correct' | 'incorrect' | 'milestone'

const SECOND_PULSE_MS = 110

function pulse(type: 'light' | 'medium') {
  // Devices without vibration, or with it switched off, stay silent.
  // #ifdef MP-WEIXIN
  uni.vibrateShort({ type, fail: () => {} })
  // #endif
  // #ifndef MP-WEIXIN
  void type
  // #endif
}

/** One light pulse for a correct answer, two for an incorrect one, one medium for a rare moment. */
export function playHaptic(meaning: HapticMeaning) {
  if (meaning === 'milestone') {
    pulse('medium')
    return
  }
  pulse('light')
  if (meaning === 'incorrect')
    setTimeout(pulse, SECOND_PULSE_MS, 'light')
}
