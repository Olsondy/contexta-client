import type { BadgeDefinition } from './growth-badges'

interface SummaryDaily {
  goalQuestionCount: number | null
  handledQuestionCount: number
  goalReached: boolean
}

export interface SessionSummaryInput {
  purpose: 'practice' | 'review'
  word: string
  questionTotal: number
  /** Foreground time on the practice page during this visit. */
  foregroundMs: number
  /** Reward of the event that completed the session; null when it is not known (e.g. conflict recovery). */
  reward: {
    sessionXpGranted: number
    completionPointsGranted: number
    badgesGranted: string[]
    daily: SummaryDaily
    /** The level change across this session; null when it crossed no level. */
    sessionLevelUp?: { from: number, to: number } | null
  } | null
  /** Account overview re-read after completion; null while unavailable. */
  growth: {
    daily: SummaryDaily
    practiceDays: { currentStreak: number }
    badgeCatalog?: readonly BadgeDefinition[]
  } | null
}

export interface SessionSummaryFact {
  key: 'time' | 'xp' | 'level' | 'points' | 'streak' | 'badges'
  label: string
  value: string
  note?: string
}

export interface SessionSummary {
  /** Full sentence for assistive technology, e.g. "prized 已完整学完". */
  title: string
  status: '已完整学完' | '复习已完成'
  copy: string
  facts: SessionSummaryFact[]
}

export function formatPracticeDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  if (minutes === 0)
    return `${rest} 秒`
  return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`
}

/**
 * Completion summary for one finished session. Every grant comes from the Server: amounts that are
 * not known are left out rather than estimated, and first-completion points appear only when the
 * completing practice event actually granted them.
 */
export function summarizeCompletedSession(input: SessionSummaryInput): SessionSummary {
  const { purpose, word, reward, growth } = input
  const facts: SessionSummaryFact[] = [
    { key: 'time', label: '练习时长', value: formatPracticeDuration(input.foregroundMs), note: '短训练参考 5–10 分钟' },
  ]
  if (reward) {
    if (reward.sessionXpGranted > 0)
      facts.push({ key: 'xp', label: '本次 XP', value: `+${reward.sessionXpGranted}` })
    // Only the Server's report of a crossed level; nothing is inferred from the XP.
    if (reward.sessionLevelUp && reward.sessionLevelUp.to > reward.sessionLevelUp.from)
      facts.push({ key: 'level', label: '等级', value: `升到 Lv ${reward.sessionLevelUp.to}` })
    if (purpose === 'practice' && reward.completionPointsGranted > 0)
      facts.push({ key: 'points', label: '首次完成积分', value: `+${reward.completionPointsGranted}` })
  }
  if (growth && growth.practiceDays.currentStreak > 0)
    facts.push({ key: 'streak', label: '连续练习', value: `${growth.practiceDays.currentStreak} 天` })
  const badges = growth?.badgeCatalog?.filter(badge => badge.id !== 'accountWelcome' && reward?.badgesGranted.includes(badge.id)) ?? []
  if (badges.length > 0)
    facts.push({ key: 'badges', label: '新勋章', value: badges.map(badge => badge.name).join('、') })

  const status = purpose === 'review' ? '复习已完成' : '已完整学完'
  const copy = purpose === 'review'
    ? '当前需要复习的题目已经处理完，可以返回继续选词。'
    : `${input.questionTotal} 道基础练习已经完成，这个单词已计入完整学完进度。`
  return { title: `${word} ${status}`, status, copy, facts }
}

/** Accumulates time only between resume and pause; the page pauses it whenever it leaves the foreground. */
export function createForegroundClock() {
  let total = 0
  let since: number | null = null
  return {
    resume(now: number) {
      since ??= now
    },
    pause(now: number) {
      if (since === null)
        return
      total += Math.max(0, now - since)
      since = null
    },
    elapsed(now: number) {
      return total + (since === null ? 0 : Math.max(0, now - since))
    },
  }
}
