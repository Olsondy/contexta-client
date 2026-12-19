import type { WordbookAccess } from '@/domain/wordbook-access'
import { formatEntitlementDate } from '@/domain/entitlements'

/** Device-local calendar date of an instant; never used to infer reward or daily-goal facts. */
function localDate(value: string | Date): string | null {
  const time = value instanceof Date ? value.getTime() : Date.parse(value)
  if (Number.isNaN(time))
    return null
  const date = new Date(time)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function formatDate(date: string, withYear: boolean): string {
  const [year, month, day] = date.split('-').map(Number)
  return withYear ? `${year} 年 ${month} 月 ${day} 日` : `${month} 月 ${day} 日`
}

/** "今天", "昨天", or a date; the year appears only when it differs from the current one. */
export function describeLastLearned(lastLearnedAt: string | null | undefined, now: Date): string | null {
  if (!lastLearnedAt)
    return null
  const date = localDate(lastLearnedAt)
  const today = localDate(now)
  if (!date || !today)
    return null
  if (date === today)
    return '今天'
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (date === localDate(yesterday))
    return '昨天'
  return formatDate(date, date.slice(0, 4) !== today.slice(0, 4))
}

export interface WordbookDetailInput extends WordbookAccess {
  title: string
  completedWordCount: number
  vocabularyTotal: number
  hasLearningRecord: boolean
  lastLearnedAt?: string | null
  firstLearnedAt?: string | null
  totalHandledQuestionCount?: number
  accessExpiresAt?: string | null
}

/** The access card under the progress bar of a paid wordbook (Client ADR 0043 §2); null for free ones. */
export type WordbookDetailAccess
  = | { kind: 'trial', trialWordCount: number, trialCompleted: number, total: number }
    | { kind: 'unlocked', term: string }

export interface WordbookDetailFact {
  key: 'firstLearned' | 'totalHandled' | 'lastLearned' | 'remaining'
  label: string
  value: string
}

export interface WordbookDetail {
  completed: number
  total: number
  /** Share of the wordbook completed, 0 to 1. */
  ratio: number
  facts: WordbookDetailFact[]
  access: WordbookDetailAccess | null
  /** Full sentence for assistive technology. */
  label: string
}

/**
 * What the wordbook detail dialog shows from the facts the Server already reports. A fact the Server
 * did not report is left out, never estimated.
 */
export function describeWordbookDetail(wordbook: WordbookDetailInput, now: Date): WordbookDetail {
  const total = Math.max(0, wordbook.vocabularyTotal)
  const completed = Math.min(Math.max(0, wordbook.completedWordCount), total)
  const remaining = total - completed
  const lastLearned = wordbook.hasLearningRecord
    ? describeLastLearned(wordbook.lastLearnedAt, now)
    : '尚未开始'
  const facts: WordbookDetailFact[] = []
  // The Server reports the start and the total together; before it does, neither is shown.
  if (wordbook.firstLearnedAt !== undefined && typeof wordbook.totalHandledQuestionCount === 'number') {
    const started = wordbook.firstLearnedAt ? localDate(wordbook.firstLearnedAt) : null
    facts.push({ key: 'firstLearned', label: '开始学习', value: started ? formatDate(started, true) : '尚未开始' })
    facts.push({ key: 'totalHandled', label: '累计做题', value: `${Math.max(0, wordbook.totalHandledQuestionCount)} 题` })
  }
  if (lastLearned)
    facts.push({ key: 'lastLearned', label: '最近学习', value: lastLearned })
  facts.push({ key: 'remaining', label: '还剩', value: `${remaining} 词` })
  return {
    completed,
    total,
    ratio: total === 0 ? 0 : completed / total,
    facts,
    access: describeAccess(wordbook, completed, total),
    label: `${wordbook.title}，完整学完 ${completed} / ${total}，还剩 ${remaining} 词${
      lastLearned ? `，最近学习${lastLearned}` : ''}`,
  }
}

function describeAccess(wordbook: WordbookDetailInput, completed: number, total: number): WordbookDetailAccess | null {
  if (wordbook.accessTier !== 'paid' || !wordbook.learnable)
    return null
  if (wordbook.learnable === 'all') {
    const expiresAt = wordbook.accessExpiresAt
    return { kind: 'unlocked', term: expiresAt ? `${formatEntitlementDate(expiresAt)}到期` : '永久' }
  }
  const trialWordCount = Math.min(wordbook.trialWordCount ?? 0, total)
  // Completed words beyond the trial can only come from an earlier entitlement; the bar stops at the trial.
  return { kind: 'trial', trialWordCount, trialCompleted: Math.min(completed, trialWordCount), total }
}

/** One word tile in the wordbook detail list (#134). */
export interface WordbookWordTile {
  key: string
  word: string
  /** American phonetics, falling back to British. */
  phonetic: string
  /** Needs an entitlement: shown in full but cannot be opened (Client ADR 0043 §2). */
  locked: boolean
  done: boolean
  /** "已做/总题" for a word started but not finished; null otherwise. */
  progress: string | null
  /** The next word to learn. */
  current: boolean
}

export interface WordbookWordSection {
  key: 'learnable' | 'locked'
  /** Only a trial wordbook names its sections; a single list has no heading. */
  title: string | null
  words: WordbookWordTile[]
}

export interface WordbookWordList {
  total: number
  sections: WordbookWordSection[]
  /** Key of the next word to learn, or null once every learnable word is done. */
  currentKey: string | null
}

interface ListedTrack {
  word: string
  releaseItemId?: string
  position?: number
  phonetics: { us: string, uk: string }
  questionCompleted: number
  questionTotal: number
}

interface ListedLockedWord {
  word: string
  releaseItemId: string
  position: number
  phonetics: { us: string, uk: string }
}

function byPosition<T extends { position?: number }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, order: item.position ?? index }))
    .sort((left, right) => left.order - right.order)
    .map(entry => entry.item)
}

/**
 * The words of one wordbook in release order: learnable words first, then the words a trial cannot
 * open yet. Progress comes from the tracks already loaded for the home deck; nothing is fetched.
 */
export function describeWordbookWords(tracks: readonly ListedTrack[], lockedWords: readonly ListedLockedWord[]): WordbookWordList {
  const learnable = byPosition(tracks)
  const current = learnable.find(track => track.questionCompleted < track.questionTotal) ?? null
  const currentKey = current ? current.releaseItemId ?? current.word : null
  const learnableTiles = learnable.map((track): WordbookWordTile => {
    const key = track.releaseItemId ?? track.word
    const done = track.questionTotal > 0 && track.questionCompleted >= track.questionTotal
    return {
      key,
      word: track.word,
      phonetic: track.phonetics.us || track.phonetics.uk,
      locked: false,
      done,
      progress: !done && track.questionCompleted > 0 ? `${track.questionCompleted}/${track.questionTotal}` : null,
      current: key === currentKey,
    }
  })
  const lockedTiles = byPosition(lockedWords).map((word): WordbookWordTile => ({
    key: word.releaseItemId,
    word: word.word,
    phonetic: word.phonetics.us || word.phonetics.uk,
    locked: true,
    done: false,
    progress: null,
    current: false,
  }))
  const trial = lockedTiles.length > 0
  const sections: WordbookWordSection[] = []
  if (learnableTiles.length)
    sections.push({ key: 'learnable', title: trial ? `试学 · 前 ${learnableTiles.length} 词` : null, words: learnableTiles })
  if (trial)
    sections.push({ key: 'locked', title: `取得权益后可学 · ${lockedTiles.length} 词`, words: lockedTiles })
  return { total: learnableTiles.length + lockedTiles.length, sections, currentKey }
}
