import type { WordbookId } from './wordbooks'

export interface RecentLearningDay {
  key: string
  label: string
  accessibleLabel: string
  completedWordCount: number
  isToday: boolean
}

export interface LearningActivityRecord {
  date: string
  completedWordCount: number
}

const weekdayLabels = ['日', '一', '二', '三', '四', '五', '六'] as const

const fixtureRecentCompletedWords: Record<WordbookId, readonly number[]> = {
  ielts: [0, 0, 0, 0, 0, 0, 0],
  toefl: [1, 0, 2, 1, 0, 1, 2],
}

function getSafeReferenceDate(referenceDate: Date): Date {
  if (Number.isNaN(referenceDate.getTime()))
    return new Date(2026, 0, 1, 12)

  const date = new Date(referenceDate)
  date.setHours(12, 0, 0, 0)
  return date
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getRecentLearningActivity(
  records: readonly LearningActivityRecord[],
  referenceDate = new Date(),
): RecentLearningDay[] {
  const safeReferenceDate = getSafeReferenceDate(referenceDate)
  const completedByDate = new Map(records.map(record => [
    record.date,
    Math.max(0, Math.trunc(record.completedWordCount)),
  ]))

  return Array.from({ length: 7 }, (_, index) => {
    const daysAgo = 6 - index
    const date = new Date(safeReferenceDate)
    date.setDate(safeReferenceDate.getDate() - daysAgo)
    const weekday = weekdayLabels[date.getDay()]
    const isToday = daysAgo === 0
    const dateKey = formatLocalDate(date)

    return {
      key: dateKey,
      label: isToday ? '今' : weekday,
      accessibleLabel: isToday ? '今天' : `${daysAgo}天前，周${weekday}`,
      completedWordCount: completedByDate.get(dateKey) ?? 0,
      isToday,
    }
  })
}

export function getFixtureRecentLearningActivity(
  wordbookId: WordbookId,
  referenceDate = new Date(),
): RecentLearningDay[] {
  const counts = fixtureRecentCompletedWords[wordbookId]
  const safeReferenceDate = getSafeReferenceDate(referenceDate)

  const records = counts.map((completedWordCount, index) => {
    const daysAgo = counts.length - index - 1
    const date = new Date(safeReferenceDate)
    date.setDate(safeReferenceDate.getDate() - daysAgo)

    return {
      date: formatLocalDate(date),
      completedWordCount,
    }
  })

  return getRecentLearningActivity(records, safeReferenceDate)
}

/** Tallest bar in the seven-day questions chart. */
export const ACTIVITY_BAR_MAX_PX = 60

interface QuestionActivityRecord {
  date: string
  completedWordCount: number
  handledQuestionCount?: number | null
  goalReached?: boolean | null
}

export interface WeekQuestionBar {
  key: string
  label: string
  isToday: boolean
  count: number
  /** The Server's verdict for that day; never recomputed from today's goal. */
  reached: boolean
  height: number
}

export interface WeekQuestionChart {
  total: number
  reachedDays: number
  /** Height of the read-only current-goal line; null without a goal. */
  goalLineHeight: number | null
  bars: WeekQuestionBar[]
  label: string
}

/**
 * The seven-day questions chart (ADR 0025 / Server ADR 0050): questions handled per day, days marked
 * reached exactly as the Server reported them, and today's goal as a read-only line. Null when any
 * of the seven days has no question count, so the page can keep the completed-word chart instead.
 */
export function describeWeekQuestions(
  records: readonly QuestionActivityRecord[],
  referenceDate: Date,
  goal: number | null,
): WeekQuestionChart | null {
  const byDate = new Map(records.map(record => [record.date, record]))
  const days = getRecentLearningActivity(records, referenceDate).map((day) => {
    const record = byDate.get(day.key)
    const count = record?.handledQuestionCount
    return { day, count: typeof count === 'number' && count >= 0 ? Math.trunc(count) : null, reached: record?.goalReached === true }
  })
  if (days.some(item => item.count === null))
    return null

  const scaleTop = Math.max(1, goal ?? 0, ...days.map(item => item.count ?? 0))
  const scale = (value: number) => Math.round(value / scaleTop * ACTIVITY_BAR_MAX_PX)
  const bars = days.map(({ day, count, reached }) => ({
    key: day.key,
    label: day.label,
    isToday: day.isToday,
    count: count ?? 0,
    reached,
    height: count ? Math.max(8, scale(count)) : 3,
  }))
  const total = bars.reduce((sum, bar) => sum + bar.count, 0)
  const reachedDays = bars.filter(bar => bar.reached).length
  const details = days.map(({ day, count, reached }) => `${day.accessibleLabel}${count}题${reached ? '，达标' : ''}`).join('；')
  return {
    total,
    reachedDays,
    goalLineHeight: goal ? scale(goal) : null,
    bars,
    label: `全部词本近 7 天答题 ${total} 题${goal || reachedDays ? `，达标 ${reachedDays} 天` : ''}${goal ? `，虚线为当前目标 ${goal} 题` : ''}。${details}`,
  }
}
