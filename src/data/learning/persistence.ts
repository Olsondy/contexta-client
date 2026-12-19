import type {
  LearningActivityDay,
  LearningBookmark,
  LearningProgress,
  TrainingSession,
  WordLearningProgress,
} from './models'
import type { WordbookId } from '@/domain/wordbooks'
import type { SessionStep } from '@/types/session'
import { isWordbookId } from '@/domain/wordbooks'
import {
  cloneLearningState,
  type PersistedLearningStateV1,
} from './state'

export const LEARNING_STATE_STORAGE_KEY = 'ctxa.fixture.learning-state.v1'
export const LEGACY_ACTIVE_WORDBOOK_STORAGE_KEY = 'ctxa.prototype.active-wordbook'

export interface LearningPersistence {
  read: () => unknown
  write: (serializedState: string) => boolean
}

export interface SyncKeyValueStorage {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: unknown) => void
}

export function serializeLearningState(state: PersistedLearningStateV1): string {
  return JSON.stringify(cloneLearningState(state))
}

export function hydrateLearningState(
  storedValue: unknown,
  fallback: PersistedLearningStateV1,
): PersistedLearningStateV1 {
  const parsed = parseStoredValue(storedValue)
  return isPersistedLearningStateV1(parsed)
    ? cloneLearningState(parsed)
    : cloneLearningState(fallback)
}

export function createMemoryLearningPersistence(initialValue: unknown = null): LearningPersistence & {
  current: () => unknown
} {
  let value = initialValue

  return {
    read: () => value,
    write: (serializedState) => {
      value = serializedState
      return true
    },
    current: () => value,
  }
}

export function createUniLearningPersistence(
  storage: SyncKeyValueStorage = uni,
): LearningPersistence {
  return {
    read: () => {
      try {
        return storage.getStorageSync(LEARNING_STATE_STORAGE_KEY)
      }
      catch {
        return null
      }
    },
    write: (serializedState) => {
      try {
        storage.setStorageSync(LEARNING_STATE_STORAGE_KEY, serializedState)
        return true
      }
      catch {
        return false
      }
    },
  }
}

export function readLegacyActiveWordbookPreference(
  storage: SyncKeyValueStorage,
): WordbookId | null {
  try {
    const value = storage.getStorageSync(LEGACY_ACTIVE_WORDBOOK_STORAGE_KEY)
    return isWordbookId(value) ? value : null
  }
  catch {
    return null
  }
}

function parseStoredValue(value: unknown): unknown {
  if (typeof value !== 'string')
    return value

  try {
    return JSON.parse(value)
  }
  catch {
    return null
  }
}

function isPersistedLearningStateV1(value: unknown): value is PersistedLearningStateV1 {
  if (!isRecord(value) || value.version !== 1)
    return false
  if (value.activeWordbookId !== null && !isWordbookId(value.activeWordbookId))
    return false
  if (!isRecord(value.sessions) || !Object.values(value.sessions).every(isTrainingSession))
    return false
  if (!isRecord(value.progress) || !isLearningProgress(value.progress.ielts, 'ielts') || !isLearningProgress(value.progress.toefl, 'toefl'))
    return false
  if (!Array.isArray(value.bookmarks) || !value.bookmarks.every(isLearningBookmark))
    return false
  if (!isRecord(value.activity) || !isActivityDays(value.activity.ielts) || !isActivityDays(value.activity.toefl))
    return false

  return true
}

function isTrainingSession(value: unknown): value is TrainingSession {
  return isRecord(value)
    && isWordbookId(value.wordbookId)
    && typeof value.word === 'string'
    && isFiniteNumber(value.questionNumber)
    && isFiniteNumber(value.questionTotal)
    && isFiniteNumber(value.answeredQuestionCount)
    && isSessionStep(value.step)
    && (value.answer === null || isSessionAnswer(value.answer))
    && (value.needsReview === undefined || typeof value.needsReview === 'boolean')
    && typeof value.completed === 'boolean'
    && typeof value.updatedAt === 'string'
}

function isSessionAnswer(value: unknown): boolean {
  if (!isRecord(value) || typeof value.correct !== 'boolean')
    return false

  if (value.mode === undefined)
    return typeof value.choiceId === 'string'
  if (value.mode === 'choice')
    return typeof value.choiceId === 'string'
  return value.mode === 'revealed' && value.choiceId === null && value.correct === false
}

function isLearningProgress(value: unknown, wordbookId: 'ielts' | 'toefl'): value is LearningProgress {
  return isRecord(value)
    && value.wordbookId === wordbookId
    && isFiniteNumber(value.completedWordCount)
    && isFiniteNumber(value.vocabularyTotal)
    && Array.isArray(value.words)
    && value.words.every(isWordLearningProgress)
}

function isWordLearningProgress(value: unknown): value is WordLearningProgress {
  return isRecord(value)
    && typeof value.word === 'string'
    && isFiniteNumber(value.answeredQuestionCount)
    && isFiniteNumber(value.questionTotal)
    && typeof value.completed === 'boolean'
    && typeof value.updatedAt === 'string'
}

function isLearningBookmark(value: unknown): value is LearningBookmark {
  return isRecord(value)
    && isWordbookId(value.wordbookId)
    && typeof value.word === 'string'
    && typeof value.createdAt === 'string'
}

function isActivityDays(value: unknown): value is LearningActivityDay[] {
  return Array.isArray(value) && value.every(day => (
    isRecord(day)
    && typeof day.date === 'string'
    && isFiniteNumber(day.completedWordCount)
  ))
}

function isSessionStep(value: unknown): value is SessionStep {
  return value === 'question' || value === 'feedback' || value === 'explanation'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
