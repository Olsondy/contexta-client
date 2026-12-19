interface PracticeGrowth {
  daily: { date: string }
  /** Distinct words completed across the account, as the Server counts them. */
  learnedWordCount?: number
  practiceDays: {
    currentStreak: number
    longestStreak: number
    totalDays: number
    lastCompletedDate: string | null
  }
}

export interface PracticeSummary {
  streakDays: number
  longestStreak: number
  totalDays: number
  /** Distinct words completed across the account; null until the Server reports it. */
  learnedWords: number | null
  /** Whether today already counts towards the streak, and what keeps or restarts it. */
  streakStatus: string
  streakCountedToday: boolean
  /** One line under the "练习积累" title on 我的. */
  line: string
  /** Full sentence for assistive technology, including what a tap does. */
  label: string
}

/**
 * All-wordbook practice accumulation for 我的 and its dialog. Streaks count days with one finished
 * question group, independent of the daily goal. Completed words are the Server's account-wide count
 * of distinct words (Server ADR 0058); per-wordbook counts are never added up, since a word finished
 * in two wordbooks would count twice.
 */
export function describePracticeSummary(growth: PracticeGrowth): PracticeSummary {
  const { currentStreak, longestStreak, totalDays, lastCompletedDate } = growth.practiceDays
  const streakCountedToday = lastCompletedDate !== null && lastCompletedDate === growth.daily.date
  const streakStatus = streakCountedToday
    ? '今天已计入'
    : currentStreak > 0 ? '今天学完一组可续上' : '学完一组重新计数'
  const learnedWords = typeof growth.learnedWordCount === 'number' && growth.learnedWordCount >= 0 ? growth.learnedWordCount : null
  const learned = learnedWords === null ? '' : ` · 学完 ${learnedWords} 词`
  return {
    streakDays: currentStreak,
    longestStreak,
    totalDays,
    learnedWords,
    streakStatus,
    streakCountedToday,
    line: `连续 ${currentStreak} 天 · 累计练习 ${totalDays} 天${learned}`,
    label: `练习积累：连续练习 ${currentStreak} 天，${streakStatus}，累计练习 ${totalDays} 天${learnedWords === null ? '' : `，完整学完 ${learnedWords} 词`}。查看全部词本的练习积累`,
  }
}
