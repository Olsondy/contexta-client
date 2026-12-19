export interface ResumableSession {
  wordbookId: string
  wordId: string
  releaseItemId: string
  purpose: 'practice' | 'review'
  status: 'inProgress' | 'completed' | 'superseded' | 'revoked'
  handledQuestionCount: number
  questionCount: number
  lastActivityAt: string
}

/**
 * The unfinished question group to continue in a wordbook: still in progress, with questions left,
 * most recently active first. Sessions of other wordbooks, finished or retired sessions never qualify.
 */
export function pickResumableSession(
  sessions: readonly ResumableSession[],
  wordbookId: string,
): ResumableSession | null {
  const candidates = sessions.filter(session => (
    session.wordbookId === wordbookId
    && session.status === 'inProgress'
    && session.questionCount > 0
    && session.handledQuestionCount >= 0
    && session.handledQuestionCount < session.questionCount
  ))
  if (candidates.length === 0)
    return null
  return candidates.reduce((latest, session) => (
    Date.parse(session.lastActivityAt) > Date.parse(latest.lastActivityAt) ? session : latest
  ))
}

export interface ResumeTarget {
  wordbookId: string
  word: string
  /** 1-based position of the next question. */
  questionNumber: number
  questionTotal: number
}

/** Button text and its accessible sentence for continuing at a known question. */
export function describeResumeTarget(target: ResumeTarget): { title: string, detail: string, label: string } {
  return {
    title: `继续学习 ${target.word}`,
    detail: `第 ${target.questionNumber} / ${target.questionTotal} 题`,
    label: `继续学习 ${target.word}，从第 ${target.questionNumber} 题开始，共 ${target.questionTotal} 题`,
  }
}

/** One unfinished question group in the progress drawer (Client ADR 0042). */
export interface ResumeEntry {
  wordbookId: string
  word: string
  purpose: 'practice' | 'review'
  /** Questions already handled, and the group's total. */
  handled: number
  total: number
  lastActivityAt: string
  /** The word went back behind the trial when an entitlement ended (Client ADR 0043 §2). */
  locked?: boolean
}

/**
 * Every unfinished question group of a wordbook, most recently active first. The same rule as
 * {@link pickResumableSession}: in progress, with questions left, of this wordbook only.
 */
export function listResumableSessions(
  sessions: readonly ResumableSession[],
  wordbookId: string,
): ResumableSession[] {
  return sessions
    .filter(session => (
      session.wordbookId === wordbookId
      && session.status === 'inProgress'
      && session.questionCount > 0
      && session.handledQuestionCount >= 0
      && session.handledQuestionCount < session.questionCount
    ))
    .sort((left, right) => Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt))
}

export type ResumeSectionId = 'today' | 'yesterday' | 'earlier'

export interface ResumeSection {
  id: ResumeSectionId
  title: string
  entries: ResumeEntry[]
}

const sectionTitles: Record<ResumeSectionId, string> = { today: '今天', yesterday: '昨天', earlier: '更早' }

function localDay(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Groups entries by the learner's local calendar day relative to `now`; empty sections are left out. */
export function groupResumeEntries(entries: readonly ResumeEntry[], now: Date): ResumeSection[] {
  const today = localDay(now.getTime())
  const yesterday = localDay(today - 12 * 3600 * 1000)
  const sections: ResumeSection[] = (['today', 'yesterday', 'earlier'] as const).map(id => ({ id, title: sectionTitles[id], entries: [] }))
  for (const entry of entries) {
    const day = localDay(Date.parse(entry.lastActivityAt))
    const section = day >= today ? sections[0] : day >= yesterday ? sections[1] : sections[2]
    section.entries.push(entry)
  }
  return sections.filter(section => section.entries.length > 0)
}

/** Time shown on a row: clock time for today, otherwise month and day. */
export function resumeEntryTime(entry: ResumeEntry, now: Date): string {
  const time = new Date(Date.parse(entry.lastActivityAt))
  const pad = (value: number) => String(value).padStart(2, '0')
  if (localDay(time.getTime()) >= localDay(now.getTime()))
    return `${pad(time.getHours())}:${pad(time.getMinutes())}`
  return `${time.getMonth() + 1}月${time.getDate()}日`
}
