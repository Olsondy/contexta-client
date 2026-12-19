import type { GoalPlan, GoalTargets } from '@/domain/goal-plan'
import { goalPlanRows, goalPlanStatus } from '@/domain/goal-plan'

interface TodayDaily {
  date: string
  goalQuestionCount: number | null
  handledQuestionCount: number
  goalReached: boolean
}

/** Segments in the 今日 arc. */
export const TODAY_ARC_SEGMENTS = 11

/**
 * How many arc segments are lit: the share of today's goal, rounded. Any practice lights at least one
 * segment; without a goal, or before the first question, none are lit.
 */
export function litArcSegments(handled: number, goal: number | null, segments = TODAY_ARC_SEGMENTS): number {
  if (goal === null || goal <= 0 || handled <= 0)
    return 0
  return Math.min(segments, Math.max(1, Math.round(Math.min(1, handled / goal) * segments)))
}

export interface TodayGoalDescription {
  caption: string
  unit: string
  state: 'no-goal' | 'open' | 'reached'
  litSegments: number
  handled: number
  valueText: string
  goal: number | null
  /** Line under the count: what is left, that the goal is reached, or that no goal is set. */
  hint: string
  /** Text of the goal entry under the arc. */
  entryText: string
  entryLabel: string
  /** Full sentence describing the arc for assistive technology. */
  label: string
}

/** The 今日 arc and its goal entry, from the Server's daily progress. Counts are never capped. */
export function describeTodayGoal(daily: TodayDaily): TodayGoalDescription {
  const handled = Math.max(0, daily.handledQuestionCount)
  const metric = { caption: '答题进度', unit: '题', valueText: String(handled) }
  const goal = daily.goalQuestionCount
  if (goal === null) {
    return {
      ...metric,
      state: 'no-goal',
      litSegments: 0,
      handled,
      goal,
      hint: '还没有设置每日目标',
      entryText: '设置每日目标',
      entryLabel: '设置每日目标',
      label: `今日已练 ${handled} 题，还没有设置每日目标`,
    }
  }
  const entry = { entryText: `每天 ${goal} 题 · 调整`, entryLabel: `调整每日目标，当前每天 ${goal} 题` }
  if (daily.goalReached) {
    return {
      ...metric,
      state: 'reached',
      litSegments: TODAY_ARC_SEGMENTS,
      handled,
      goal,
      hint: '今天的目标，达成啦',
      ...entry,
      label: `今日已练 ${handled} 题，目标 ${goal} 题，已达成`,
    }
  }
  const left = Math.max(0, goal - handled)
  return {
    ...metric,
    state: 'open',
    litSegments: litArcSegments(handled, goal),
    handled,
    goal,
    hint: `还差 ${left} 题`,
    ...entry,
    label: `今日已练 ${handled} 题，目标 ${goal} 题，还差 ${left} 题`,
  }
}

/** Equal-weight display progress from confirmed facts; never creates an achievement or reward. */
export function describeTodayPlanGoal(plan: GoalPlan): TodayGoalDescription & { percentage: number, focusKey: keyof GoalTargets | null } {
  const enabled = plan.enabled && plan.targets !== null
  const rows = goalPlanRows(plan)
  // Keep sub-minute progress in the arc; the central time count uses whole minutes.
  const ratios = rows.map(row => row.key === 'minutes' && plan.targets
    ? Math.min(1, Math.max(0, plan.progress.seconds) / (plan.targets.minutes * 60))
    : Math.max(0, row.ratio))
  const ratio = enabled ? ratios.reduce((total, value) => total + value, 0) / rows.length : 0
  const reached = enabled && rows.every(row => row.reached) && plan.satisfied !== false
  // Rounding must never show a full arc or 100% while any target is still unfinished.
  const percentage = reached ? 100 : Math.min(99, Math.floor(ratio * 100))
  const focus = enabled ? rows.find(row => !row.reached) : undefined
  const status = goalPlanStatus(plan)
  const hint = focus ? `还差 ${Math.max(0, focus.target - focus.value)} ${focus.unit}` : status
  return {
    focusKey: focus?.key ?? null,
    caption: focus?.key === 'questions' ? '答题进度' : focus?.label ?? '今日目标',
    unit: focus?.unit ?? '',
    state: !enabled ? 'no-goal' : reached ? 'reached' : 'open',
    litSegments: Math.min(reached ? TODAY_ARC_SEGMENTS : TODAY_ARC_SEGMENTS - 1, litArcSegments(ratio, enabled ? 1 : null)),
    percentage,
    handled: focus?.value ?? 0,
    valueText: focus ? String(focus.value) : !enabled ? '已关闭' : reached ? '已达成' : '三项完成',
    goal: focus?.target ?? null,
    hint,
    entryText: '调整每日目标',
    entryLabel: '调整每日题数、练习时间和完成词数目标',
    label: enabled ? `今日整体进度 ${percentage}%，${status}${focus ? `；${focus.label} ${focus.value} / ${focus.target} ${focus.unit}，${hint}` : ''}` : hint,
  }
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** "10 月 11 日 · 周日" from the Server's `YYYY-MM-DD`; empty when the date is unreadable. */
export function formatTodayDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match)
    return ''
  const [year, month, day] = match.slice(1).map(Number)
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return `${month} 月 ${day} 日 · ${WEEKDAYS[weekday]}`
}

interface TodaySummaryInput {
  handledQuestionCount: number
  xpGranted: number
  pointsGranted: number
  wordbooks: readonly {
    wordbookId: string
    name: string
    handledQuestionCount: number
    completedWordCount: number
    xpGranted: number
    pointsGranted: number
    lastActivityAt: string
  }[]
}

export interface TodayCard {
  key: 'points' | 'xp' | 'questions'
  label: string
  value: string
  /** Full sentence for assistive technology. */
  aria: string
}

/**
 * The three cards under the arc: points and XP granted today, then the day's question total. Points
 * and XP exist only in the Server's summary; without it only the question total is shown, from the
 * same daily progress as the arc. The total is never capped at the goal.
 */
export function describeTodayCards(daily: Pick<TodayDaily, 'handledQuestionCount'>, summary: TodaySummaryInput | null): TodayCard[] {
  const cards: TodayCard[] = []
  if (summary) {
    cards.push({ key: 'points', label: '积分', value: `+${Math.max(0, summary.pointsGranted)}`, aria: `今天获得 ${Math.max(0, summary.pointsGranted)} 积分` })
    cards.push({ key: 'xp', label: 'XP', value: `+${Math.max(0, summary.xpGranted)}`, aria: `今天获得 ${Math.max(0, summary.xpGranted)} XP` })
  }
  const questions = Math.max(0, summary ? summary.handledQuestionCount : daily.handledQuestionCount)
  cards.push({ key: 'questions', label: '总题数', value: String(questions), aria: `今天答了 ${questions} 题` })
  return cards
}

/** Device-local `HH:mm` for an instant; business-day membership comes only from the Server. */
function localTime(value: string): string {
  const time = Date.parse(value)
  if (Number.isNaN(time))
    return ''
  const date = new Date(time)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export interface TodayWordbookRow {
  wordbookId: string
  name: string
  /** Null when the wordbook is no longer in the account's list, so only its name is shown. */
  coverUrl: string | null
  /** "最近练习 10:42"; empty when the time is unreadable. */
  lastActivity: string
  questions: number
  facts: { label: string, value: string }[]
  /** Full sentence for assistive technology. */
  label: string
}

/**
 * Today's practice per wordbook, in the Server's order (most recently active first). The Server names
 * every wordbook; the untitled small cover comes from the account's wordbook list when the wordbook is still in it.
 */
export function describeTodayWordbooks(
  summary: TodaySummaryInput,
  wordbooks: readonly { id: string, coverUrl: string, thumbnailUrl?: string }[],
): TodayWordbookRow[] {
  const covers = new Map(wordbooks.map(wordbook => [wordbook.id, wordbook.thumbnailUrl || wordbook.coverUrl]))
  return summary.wordbooks.map((item) => {
    const time = localTime(item.lastActivityAt)
    const questions = Math.max(0, item.handledQuestionCount)
    const words = Math.max(0, item.completedWordCount)
    const xp = Math.max(0, item.xpGranted)
    const points = Math.max(0, item.pointsGranted)
    return {
      wordbookId: item.wordbookId,
      name: item.name,
      coverUrl: covers.get(item.wordbookId) || null,
      lastActivity: time ? `最近练习 ${time}` : '',
      questions,
      facts: [
        { label: '学完', value: `${words} 词` },
        { label: 'XP', value: `+${xp}` },
        { label: '积分', value: `+${points}` },
      ],
      label: `${item.name}，今天答了 ${questions} 题，学完 ${words} 词，获得 ${xp} XP、${points} 积分${time ? `，最近练习 ${time}` : ''}`,
    }
  })
}
