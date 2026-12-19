import { describe, expect, it } from 'vitest'
import { createFixtureLearningRepository, createLearningDataFacade, mapRemoteResumableSessions } from '../src/data/learning'
import { describeResumeTarget, groupResumeEntries, listResumableSessions, pickResumableSession, resumeEntryTime } from '../src/domain/resume'

function session(overrides: Partial<Parameters<typeof pickResumableSession>[0][number]> = {}) {
  return {
    wordbookId: 'toefl',
    wordId: 'word-prized',
    releaseItemId: 'item-prized',
    purpose: 'practice' as const,
    status: 'inProgress' as const,
    handledQuestionCount: 2,
    questionCount: 5,
    lastActivityAt: '2026-10-11T02:00:00Z',
    ...overrides,
  }
}

describe('resumable session', () => {
  it('picks the most recently active unfinished session of the wordbook', () => {
    const older = session({ wordId: 'word-older', lastActivityAt: '2026-10-10T02:00:00Z' })
    const latest = session({ wordId: 'word-latest', lastActivityAt: '2026-10-11T05:00:00Z' })

    expect(pickResumableSession([older, latest, session()], 'toefl')?.wordId).toBe('word-latest')
  })

  it('ignores sessions of other wordbooks', () => {
    expect(pickResumableSession([session({ wordbookId: 'ielts' })], 'toefl')).toBeNull()
  })

  it('ignores finished, retired and fully handled sessions', () => {
    expect(pickResumableSession([
      session({ status: 'completed' }),
      session({ status: 'superseded' }),
      session({ status: 'revoked' }),
      session({ handledQuestionCount: 5 }),
      session({ questionCount: 0, handledQuestionCount: 0 }),
    ], 'toefl')).toBeNull()
  })

  it('has nothing to continue without sessions', () => {
    expect(pickResumableSession([], 'toefl')).toBeNull()
  })

  it('names the word and the question it continues at', () => {
    expect(describeResumeTarget({ wordbookId: 'toefl', word: 'prized', questionNumber: 3, questionTotal: 5 })).toEqual({
      title: '继续学习 prized',
      detail: '第 3 / 5 题',
      label: '继续学习 prized，从第 3 题开始，共 5 题',
    })
  })
})

describe('resume target through the data layer', () => {
  it('maps the Server\'s resumable sessions to plain facts', () => {
    const state = {
      currentWordbook: null,
      lastLearnedAt: null,
      requestId: 'r',
      wordbooks: [],
      resumableSessions: [{
        handledQuestionCount: 2,
        lastActivityAt: '2026-10-11T02:00:00Z',
        needsReviewCount: 0,
        purpose: 'practice' as const,
        questionCount: 5,
        releaseId: 'release-1',
        releaseItemId: 'item-prized',
        sessionId: 'session-1',
        status: 'inProgress' as const,
        version: 3,
        wordbookId: 'toefl',
        wordId: 'word-prized',
      }],
    }

    expect(mapRemoteResumableSessions(state)).toEqual([session()])
  })

  it('offers the repository\'s target and nothing when the source cannot tell', async () => {
    const target = { wordbookId: 'toefl', word: 'prized', questionNumber: 3, questionTotal: 5 }
    const fixture = createFixtureLearningRepository()
    const withTarget = createLearningDataFacade({ repository: { ...fixture, getResumeTarget: async () => target } })
    const without = createLearningDataFacade({ repository: fixture })

    expect(await withTarget.getResumeTarget('toefl')).toEqual(target)
    expect(await without.getResumeTarget('toefl')).toBeNull()
  })
})

describe('progress drawer entries', () => {
  it('lists every unfinished group of the wordbook, newest first', () => {
    const listed = listResumableSessions([
      session({ wordId: 'a', lastActivityAt: '2026-10-10T02:00:00Z' }),
      session({ wordId: 'b', lastActivityAt: '2026-10-11T05:00:00Z', purpose: 'review' }),
      session({ wordId: 'c', status: 'completed' }),
      session({ wordId: 'd', handledQuestionCount: 5 }),
      session({ wordId: 'e', wordbookId: 'ielts' }),
    ], 'toefl')
    expect(listed.map(item => item.wordId)).toEqual(['b', 'a'])
  })

  it('groups by the local day and drops empty sections', () => {
    const now = new Date(2026, 10, 29, 9, 0)
    const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 30).toISOString()
    const entry = (word: string, lastActivityAt: string) => ({ wordbookId: 'toefl', word, purpose: 'practice' as const, handled: 1, total: 4, lastActivityAt })
    const sections = groupResumeEntries([
      entry('early-today', at(29, 0)),
      entry('late-yesterday', at(28, 23)),
      entry('older', at(20, 12)),
    ], now)
    expect(sections.map(section => [section.title, section.entries.map(item => item.word)])).toEqual([
      ['今天', ['early-today']],
      ['昨天', ['late-yesterday']],
      ['更早', ['older']],
    ])
    expect(groupResumeEntries([entry('x', at(29, 8))], now).map(section => section.id)).toEqual(['today'])
    expect(resumeEntryTime(entry('x', at(29, 8)), now)).toBe('08:30')
    expect(resumeEntryTime(entry('x', at(20, 12)), now)).toBe('11月20日')
  })

  it('passes the repository\'s entries through, and nothing when the source cannot tell', async () => {
    const fixture = createFixtureLearningRepository()
    const facade = createLearningDataFacade({ repository: fixture })
    const entries = await facade.listResumeEntries('toefl')
    expect(entries.length).toBeGreaterThan(0)
    expect(entries.every(item => item.wordbookId === 'toefl' && item.handled < item.total)).toBe(true)
    const without = createLearningDataFacade({ repository: { ...fixture, listResumeEntries: undefined } })
    expect(await without.listResumeEntries('toefl')).toEqual([])
  })
})
