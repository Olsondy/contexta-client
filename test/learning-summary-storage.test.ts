import { describe, expect, it } from 'vitest'
import { createLearningSummaryStorage } from '../src/services/learning-summary-storage'

function createAdapter() {
  const values = new Map<string, unknown>()
  return {
    values,
    adapter: {
      getStorageSync: (key: string) => values.get(key),
      setStorageSync: (key: string, value: string) => values.set(key, value),
    },
  }
}

const progress = {
  wordbooks: [{
    id: 'ielts' as const,
    exam: 'IELTS' as const,
    title: '雅思词汇',
    englishTitle: 'IELTS',
    description: '雅思语境练习',
    coverUrl: '/ielts.png',
    completedWordCount: 12,
    vocabularyTotal: 100,
    hasLearningRecord: true,
  }],
  activeWordbookId: 'ielts' as const,
  progress: {
    wordbookId: 'ielts' as const,
    completedWordCount: 12,
    vocabularyTotal: 100,
  },
}

const overallActivity = {
  from: '2026-09-11',
  to: '2026-09-17',
  completedWordCount: 7,
  days: [{ date: '2026-09-17', completedWordCount: 2 }],
}

describe('learning summary storage', () => {
  it('keeps progress and activity independently for each confirmed account', () => {
    const { adapter } = createAdapter()
    const storage = createLearningSummaryStorage(adapter)

    storage.writeProgress('account-a', progress)
    storage.writeOverallActivity('account-a', overallActivity)

    expect(storage.read('account-a')).toEqual({ progress, overallActivity })
    expect(storage.read('account-b')).toEqual({})
  })

  it('ignores malformed historical values', () => {
    const { adapter, values } = createAdapter()
    values.set('ctxa.learning-summary.v1.account-a', '{bad json')

    expect(createLearningSummaryStorage(adapter).read('account-a')).toEqual({})
  })

  it('retains a non-exam remote wordbook in the account progress summary', () => {
    const { adapter } = createAdapter()
    const storage = createLearningSummaryStorage(adapter)
    const businessProgress = {
      ...progress,
      activeWordbookId: 'business',
      wordbooks: [{
        ...progress.wordbooks[0],
        id: 'business',
        exam: undefined,
        purposeCode: 'purpose-0123456789abcdef01234567',
        purposeName: '商务沟通',
        themeName: '会议与谈判',
        title: '商务词汇',
      }],
    }

    storage.writeProgress('account-a', businessProgress)
    expect(storage.read('account-a').progress).toEqual(businessProgress)
  })
})
