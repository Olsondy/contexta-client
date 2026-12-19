import type { WordCardProgress } from '../src/domain/word-card'
import { describe, expect, it } from 'vitest'
import { getWordCardActionLabel } from '../src/domain/word-card'

const initial: WordCardProgress = {
  completed: false,
  answeredQuestionCount: 0,
  questionTotal: 6,
  needsReviewCount: 0,
  hasInProgressSession: false,
  nextPurpose: 'practice',
}

describe('word card action', () => {
  it.each<[string, WordCardProgress | null, string]>([
    ['unknown', null, '进入练习'],
    ['new word', initial, '开始学习 · 6 道题'],
    ['all correct', { ...initial, completed: true }, '再练一次 · 6 道题'],
    ['needs review', { ...initial, completed: true, nextPurpose: 'review', needsReviewCount: 2 }, '复习错题 · 2 道题'],
    ['practice started with no answers', { ...initial, hasInProgressSession: true }, '继续学习 · 0 / 6 题'],
    ['partly answered', { ...initial, hasInProgressSession: true, answeredQuestionCount: 1 }, '继续学习 · 1 / 6 题'],
    ['unfinished practice with review-needed answers', { ...initial, hasInProgressSession: true, answeredQuestionCount: 2 }, '继续学习 · 2 / 6 题'],
    ['repeat in progress', { ...initial, completed: true, hasInProgressSession: true, answeredQuestionCount: 1 }, '继续学习 · 1 / 6 题'],
    ['review in progress', { ...initial, completed: true, hasInProgressSession: true, nextPurpose: 'review', answeredQuestionCount: 1, questionTotal: 2 }, '继续复习 · 1 / 2 题'],
  ])('%s', (_name, progress, expected) => {
    expect(getWordCardActionLabel(progress)).toBe(expected)
  })
})
