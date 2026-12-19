import type { LearningWordbook, OverallLearningActivitySummary } from '@/data/learning'
import type { WordbookId } from '@/domain/wordbooks'
import { isWordbookId } from '@/domain/wordbooks'

const STORAGE_PREFIX = 'ctxa.learning-summary.v1.'

export interface LearningProgressTotals {
  wordbookId: WordbookId
  completedWordCount: number
  vocabularyTotal: number
}

export interface LearningProgressSummary {
  wordbooks: LearningWordbook[]
  activeWordbookId: WordbookId | null
  progress: LearningProgressTotals | null
}

export interface LearningSummarySnapshot {
  progress?: LearningProgressSummary
  overallActivity?: OverallLearningActivitySummary
}

export interface LearningSummaryStorageAdapter {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: string) => void
}

function defaultStorageAdapter(): LearningSummaryStorageAdapter {
  return {
    getStorageSync: key => uni.getStorageSync(key),
    setStorageSync: (key, value) => uni.setStorageSync(key, value),
  }
}

function storageKey(accountId: string) {
  return `${STORAGE_PREFIX}${encodeURIComponent(accountId)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isWordbook(value: unknown): value is LearningWordbook {
  return isRecord(value)
    && isWordbookId(value.id)
    && (value.exam === undefined || value.exam === 'IELTS' || value.exam === 'TOEFL')
    && (value.purposeCode === undefined || typeof value.purposeCode === 'string')
    && (value.purposeName === undefined || typeof value.purposeName === 'string')
    && (value.themeName === undefined || typeof value.themeName === 'string')
    && typeof value.title === 'string'
    && typeof value.englishTitle === 'string'
    && typeof value.description === 'string'
    && typeof value.coverUrl === 'string'
    && (value.thumbnailUrl === undefined || typeof value.thumbnailUrl === 'string')
    && isFiniteNumber(value.completedWordCount)
    && isFiniteNumber(value.vocabularyTotal)
    && typeof value.hasLearningRecord === 'boolean'
}

function isProgress(value: unknown): value is LearningProgressTotals {
  return isRecord(value)
    && isWordbookId(value.wordbookId)
    && isFiniteNumber(value.completedWordCount)
    && isFiniteNumber(value.vocabularyTotal)
}

function isProgressSummary(value: unknown): value is LearningProgressSummary {
  return isRecord(value)
    && Array.isArray(value.wordbooks)
    && value.wordbooks.every(isWordbook)
    && (value.activeWordbookId === null || isWordbookId(value.activeWordbookId))
    && (value.progress === null || isProgress(value.progress))
}

function isOverallActivity(value: unknown): value is OverallLearningActivitySummary {
  return isRecord(value)
    && typeof value.from === 'string'
    && typeof value.to === 'string'
    && isFiniteNumber(value.completedWordCount)
    && Array.isArray(value.days)
    && value.days.every(day => (
      isRecord(day)
      && typeof day.date === 'string'
      && isFiniteNumber(day.completedWordCount)
    ))
}

function parseStoredSnapshot(value: unknown, accountId: string): LearningSummarySnapshot | null {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    if (!isRecord(parsed) || parsed.version !== 1 || parsed.accountId !== accountId)
      return null
    const snapshot: LearningSummarySnapshot = {}
    if (isProgressSummary(parsed.progress))
      snapshot.progress = parsed.progress
    if (isOverallActivity(parsed.overallActivity))
      snapshot.overallActivity = parsed.overallActivity
    return snapshot
  }
  catch {
    return null
  }
}

export function createLearningSummaryStorage(adapter: LearningSummaryStorageAdapter = defaultStorageAdapter()) {
  function read(accountId: string): LearningSummarySnapshot {
    try {
      return parseStoredSnapshot(adapter.getStorageSync(storageKey(accountId)), accountId) ?? {}
    }
    catch {
      return {}
    }
  }

  function write(accountId: string, snapshot: LearningSummarySnapshot) {
    try {
      adapter.setStorageSync(storageKey(accountId), JSON.stringify({
        version: 1,
        accountId,
        ...snapshot,
      }))
    }
    catch {
      // A storage failure must not replace successfully loaded server data with an error.
    }
  }

  return {
    read,
    writeProgress(accountId: string, progress: LearningProgressSummary) {
      write(accountId, { ...read(accountId), progress })
    },
    writeOverallActivity(accountId: string, overallActivity: OverallLearningActivitySummary) {
      write(accountId, { ...read(accountId), overallActivity })
    },
  }
}
