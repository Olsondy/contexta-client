import { describe, expect, it } from 'vitest'
import { describeLastLearned, describeWordbookDetail, describeWordbookWords } from '../src/domain/wordbook-detail'

const now = new Date(2026, 9, 11, 10)

describe('wordbook detail', () => {
  it('reads timestamp labels in the device calendar without inferring a reward day', () => {
    expect(describeLastLearned(new Date(2026, 9, 11, 0, 30).toISOString(), now)).toBe('今天')
    expect(describeLastLearned(new Date(2026, 9, 10, 23, 30).toISOString(), now)).toBe('昨天')
    expect(describeLastLearned('2026-08-12T03:00:00Z', now)).toBe('8 月 12 日')
    expect(describeLastLearned('2025-12-31T03:00:00Z', now)).toBe('2025 年 12 月 31 日')
    expect(describeLastLearned(null, now)).toBeNull()
    expect(describeLastLearned('not a date', now)).toBeNull()
  })

  it('describes progress and the remaining words', () => {
    const detail = describeWordbookDetail({
      title: '托福核心词',
      completedWordCount: 37,
      vocabularyTotal: 2000,
      hasLearningRecord: true,
      lastLearnedAt: '2026-10-11T01:00:00Z',
    }, now)

    expect(detail.ratio).toBeCloseTo(0.0185)
    expect(detail.facts).toEqual([
      { key: 'lastLearned', label: '最近学习', value: '今天' },
      { key: 'remaining', label: '还剩', value: '1963 词' },
    ])
  })

  it('says a wordbook has not been started', () => {
    const detail = describeWordbookDetail({
      title: '雅思核心词',
      completedWordCount: 0,
      vocabularyTotal: 3500,
      hasLearningRecord: false,
    }, now)

    expect(detail.ratio).toBe(0)
    expect(detail.facts[0]).toEqual({ key: 'lastLearned', label: '最近学习', value: '尚未开始' })
  })

  it('leaves the last learned day out when it is unknown, and never divides by zero', () => {
    const detail = describeWordbookDetail({
      title: '空词本',
      completedWordCount: 3,
      vocabularyTotal: 0,
      hasLearningRecord: true,
    }, now)

    expect(detail.ratio).toBe(0)
    expect(detail.completed).toBe(0)
    expect(detail.facts.map(fact => fact.key)).toEqual(['remaining'])
  })

  it('adds the start date and the total handled questions once the Server reports them', () => {
    const detail = describeWordbookDetail({
      title: '托福核心词',
      completedWordCount: 37,
      vocabularyTotal: 2000,
      hasLearningRecord: true,
      lastLearnedAt: '2026-10-11T01:00:00Z',
      firstLearnedAt: new Date(2026, 7, 12, 1).toISOString(),
      totalHandledQuestionCount: 412,
    }, now)

    expect(detail.facts.map(fact => [fact.label, fact.value])).toEqual([
      ['开始学习', '2026 年 8 月 12 日'],
      ['累计做题', '412 题'],
      ['最近学习', '今天'],
      ['还剩', '1963 词'],
    ])
  })

  it('shows a wordbook that was never started', () => {
    const detail = describeWordbookDetail({
      title: '雅思核心词',
      completedWordCount: 0,
      vocabularyTotal: 3500,
      hasLearningRecord: false,
      firstLearnedAt: null,
      totalHandledQuestionCount: 0,
    }, now)

    expect(detail.facts.slice(0, 2).map(fact => fact.value)).toEqual(['尚未开始', '0 题'])
  })
})

describe('wordbook word list', () => {
  const phonetics = { us: '/us/', uk: '/uk/' }
  const track = (word: string, position: number, questionCompleted: number, questionTotal = 8) => (
    { word, releaseItemId: `item-${word}`, position, phonetics, questionCompleted, questionTotal }
  )

  it('lists learnable words in release order and marks the next one to learn', () => {
    const list = describeWordbookWords([track('third', 3, 0), track('first', 1, 8), track('second', 2, 3)], [])
    expect(list.total).toBe(3)
    expect(list.sections).toHaveLength(1)
    expect(list.sections[0].title).toBeNull()
    expect(list.sections[0].words.map(tile => [tile.word, tile.done, tile.progress, tile.current])).toEqual([
      ['first', true, null, false],
      ['second', false, '3/8', true],
      ['third', false, null, false],
    ])
    expect(list.currentKey).toBe('item-second')
    expect(list.sections[0].words[0].phonetic).toBe('/us/')
  })

  it('splits a trial wordbook into the trial words and the locked rest, which keep their phonetics', () => {
    const list = describeWordbookWords(
      [track('trial', 1, 8)],
      [{ word: 'later', releaseItemId: 'item-later', position: 14, phonetics: { us: '', uk: '/uk/' } }, { word: 'next', releaseItemId: 'item-next', position: 13, phonetics }],
    )
    expect(list.sections.map(section => [section.key, section.title])).toEqual([
      ['learnable', '试学 · 前 1 词'],
      ['locked', '取得权益后可学 · 2 词'],
    ])
    expect(list.sections[1].words.map(tile => [tile.word, tile.phonetic, tile.locked])).toEqual([
      ['next', '/us/', true],
      ['later', '/uk/', true],
    ])
    // Every trial word is done and the rest is locked: nothing left to locate.
    expect(list.currentKey).toBeNull()
  })
})
