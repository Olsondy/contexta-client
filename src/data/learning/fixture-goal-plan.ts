import type { GoalPlanPort } from './goal-plan-port'
import type { LearningPersistence } from './persistence'
import type { GoalAnswers, GoalPlan, GoalTargets, PracticeInterval } from '@/domain/goal-plan'
import { cloneGoalPlan, goalPlanRows, isGoalAnswers, validGoalTargets } from '@/domain/goal-plan'

// Deterministic Mock configuration only. Remote recommendations belong exclusively to Server #77.
const presets: GoalTargets[] = [
  { minutes: 15, questions: 12, words: 3 },
  { minutes: 25, questions: 18, words: 5 },
  { minutes: 60, questions: 35, words: 8 },
  { minutes: 120, questions: 55, words: 12 },
]
const mapping = [[0, 0, 1, 1], [0, 1, 1, 2], [0, 1, 2, 3], [1, 2, 3, 3]]
const day = (at: number) => new Date(at + 8 * 3600_000).toISOString().slice(0, 10)

export function createFixtureGoalPlan(now: () => Date, persistence?: LearningPersistence) {
  let plan: GoalPlan = { onboarding: 'required', targets: null, enabled: false, date: day(now().getTime()), timezone: 'Asia/Shanghai', progress: { questions: 0, seconds: 0, words: 0 }, achievement: null }
  let questions = new Set<string>()
  let words = new Set<string>()
  let intervals: Array<[number, number]> = []
  let clock: { id: string, sequence: number, at: number } | null = null
  try {
    const stored = persistence?.read()
    const data = typeof stored === 'string' ? JSON.parse(stored) : null
    if (data?.plan && ['required', 'completed', 'exempt'].includes(data.plan.onboarding)
      && (data.plan.targets === null || validGoalTargets(data.plan.targets))
      && typeof data.plan.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.plan.date)
      && data.plan.timezone === 'Asia/Shanghai' && typeof data.plan.enabled === 'boolean'
      && data.plan.progress && ['questions', 'seconds', 'words'].every(key => Number.isSafeInteger(data.plan.progress[key]) && data.plan.progress[key] >= 0)
      && (data.plan.achievement === null || (typeof data.plan.achievement?.at === 'string' && ['practice', 'adjustment', 'reenabled'].includes(data.plan.achievement.reason)))
      && Array.isArray(data.questions) && data.questions.every((value: unknown) => typeof value === 'string')
      && Array.isArray(data.words) && data.words.every((value: unknown) => typeof value === 'string')
      && Array.isArray(data.intervals) && data.intervals.every((value: unknown) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && value[0] < value[1])) {
      plan = data.plan
      questions = new Set(data.questions)
      words = new Set(data.words)
      intervals = data.intervals
    }
  }
  catch { /* Invalid mock storage starts a fresh, explicitly Mock account scenario. */ }
  function persist() {
    persistence?.write(JSON.stringify({ plan, questions: [...questions], words: [...words], intervals }))
  }
  function refresh(reason: 'practice' | 'adjustment' | 'reenabled' = 'practice') {
    const today = day(now().getTime())
    if (today !== plan.date) {
      plan = { ...plan, date: today, progress: { questions: 0, seconds: 0, words: 0 }, achievement: null }
      questions.clear()
      words.clear()
      intervals = []
    }
    if (plan.enabled && !plan.achievement && goalPlanRows(plan).every(row => row.reached))
      plan.achievement = { at: now().toISOString(), reason }
    persist()
    return cloneGoalPlan(plan)
  }
  const port: GoalPlanPort & { reportTime: (interval: PracticeInterval) => Promise<GoalPlan> } = {
    async read() { return refresh() },
    async submitAnswers(answers: GoalAnswers) {
      if (!isGoalAnswers(answers))
        throw new Error('请完成两道问题。')
      refresh()
      const index = (value: string) => ['A', 'B', 'C', 'D'].indexOf(value)
      plan.targets = { ...presets[mapping[index(answers.schedule)][index(answers.intensity)]] }
      plan.enabled = true
      plan.onboarding = 'completed'
      return refresh('adjustment')
    },
    async update(targets, enabled) {
      if (!validGoalTargets(targets))
        throw new Error('请输入大于零的整数。')
      refresh()
      const wasEnabled = plan.enabled
      plan = { ...plan, targets: { ...targets }, enabled }
      return refresh(!wasEnabled && enabled ? 'reenabled' : 'adjustment')
    },
    async heartbeat(body) {
      const at = now().getTime()
      if (body.action === 'start') {
        clock = { id: `mock-${at}`, sequence: 0, at }
      }
      else {
        if (!clock || clock.id !== body.clockId || body.sequence !== clock.sequence + 1)
          throw new Error('Mock practice clock conflict')
        if (at > clock.at && at - clock.at <= 45000)
          await port.reportTime({ sessionId: body.sessionId, startedAt: clock.at, endedAt: at })
        clock.sequence = body.sequence
        clock.at = at
      }
      const result = { clockId: clock.id, sequence: clock.sequence, status: body.action === 'pause' ? 'paused' as const : 'active' as const }
      if (body.action === 'pause')
        clock = null
      return { clock: result, plan: refresh() }
    },
    async reportTime(interval: PracticeInterval) {
      refresh()
      if (!interval.sessionId || !Number.isFinite(interval.startedAt) || !Number.isFinite(interval.endedAt)
        || interval.endedAt <= interval.startedAt || interval.endedAt > now().getTime()) {
        throw new Error('练习时段无效。')
      }
      // This fixture projects today's clipped interval union, not historical server achievements.
      const start = new Date(`${plan.date}T00:00:00+08:00`).getTime()
      const left = Math.max(start, interval.startedAt)
      const right = Math.min(start + 86400_000, interval.endedAt)
      if (right > left)
        intervals.push([left, right])
      const merged: Array<[number, number]> = []
      for (const interval of intervals.sort((a, b) => a[0] - b[0])) {
        const last = merged.at(-1)
        if (last && interval[0] <= last[1])
          last[1] = Math.max(last[1], interval[1])
        else
          merged.push([...interval])
      }
      intervals = merged
      plan.progress.seconds = Math.floor(merged.reduce((total, [a, b]) => total + b - a, 0) / 1000)
      return refresh()
    },
  }
  return {
    port,
    record(questionId: string, word: string, completed: boolean) {
      refresh()
      questions.add(questionId)
      if (completed)
        words.add(word)
      plan.progress.questions = questions.size
      plan.progress.words = words.size
      refresh()
    },
  }
}
