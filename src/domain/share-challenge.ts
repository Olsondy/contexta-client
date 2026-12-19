import type { LearningQuestionV1, LearningSingleChoiceQuestion, LearningTrueFalseQuestion, LearningWordTrack } from '@/domain/learning-content'
import type { WordbookId } from '@/domain/wordbooks'
import { isTrialOnly } from '@/domain/wordbook-access'

// Client ADR 0044 §4–5: a learner sends one question to a friend; the friend answers it on the
// challenge page. A challenge gives no XP, points, goal progress or buddy reaction.

/** A question as a friend first sees it: the answer and explanation arrive only after answering. */
export type ChallengeQuestion
  = | Omit<LearningSingleChoiceQuestion, 'solution'>
    | Omit<LearningTrueFalseQuestion, 'solution'>

export interface ShareChallengeTicket {
  token: string
  /** The WeChat card picture of this question; null when it was not ready in time. */
  imageUrl: string | null
}

export type ShareChallenge
  = | {
    status: 'available'
    wordbookId: WordbookId
    releaseItemId: string
    wordId: string
    question: ChallengeQuestion
    /** The reader shared this question: answering belongs in their own practice. */
    sharedByMe: boolean
    /** The header's word and its pronunciation; a friend may play the audio without an entitlement. */
    word: Pick<LearningWordTrack, 'word' | 'phonetics'>
  }
  | { status: 'unavailable', wordbookId: WordbookId }

export type ShareChallengeAnswer
  = | { kind: 'singleChoice', selectedOptionId: string }
    | { kind: 'trueFalse', value: boolean }

export interface ShareChallengeResult {
  correct: boolean
  /**
   * How often this question has been answered right through challenges, 0–100 (Server ADR 0103 §2,
   * API 12.9.0). It counts answers, not people; null until the question has 20 challenge answers.
   */
  questionAccuracy: number | null
  wordbookId: WordbookId
  question: LearningQuestionV1
}

export class ShareChallengeNotFoundError extends Error {
  constructor() {
    super('挑战不存在')
    this.name = 'ShareChallengeNotFoundError'
  }
}

/** The question left the wordbook's current release after the page loaded. */
export class ShareChallengeUnavailableError extends Error {
  constructor(readonly wordbookId: WordbookId | null) {
    super('这道题已更新，去词本看看吧')
    this.name = 'ShareChallengeUnavailableError'
  }
}

export class OwnShareChallengeError extends Error {
  constructor() {
    super('自己分享的题请在练习中作答')
    this.name = 'OwnShareChallengeError'
  }
}

/** A challenge link opens the challenge page with `?token=<share token>`; sign-in reports it too. */
export const SHARE_TOKEN_QUERY_KEY = 'token'

export const CHALLENGE_PAGE_PATH = '/pages/challenge/index'
/** What WeChat sends when no challenge link could be prepared: the learn home. */
export const DEFAULT_SHARE_PATH = '/pages/index'
/** WeChat waits up to 3 seconds for the share promise; answer a little before that. */
export const SHARE_PREPARE_TIMEOUT_MS = 2500

export interface SharePayload {
  title?: string
  path: string
  imageUrl?: string
}

export function challengeShareTitle(word: string): string {
  return `这里的 ${word} 是什么意思？`
}

export function challengeSharePath(token: string): string {
  return `${CHALLENGE_PAGE_PATH}?${SHARE_TOKEN_QUERY_KEY}=${encodeURIComponent(token)}`
}

export function challengeSharePayload(word: string, ticket: Pick<ShareChallengeTicket, 'token'> & Partial<ShareChallengeTicket>): SharePayload {
  return {
    title: challengeShareTitle(word),
    path: challengeSharePath(ticket.token),
    ...(ticket.imageUrl ? { imageUrl: ticket.imageUrl } : {}),
  }
}

/**
 * Resolves the card to send; never rejects. A failed or slow token request sends the default
 * content instead, without telling the learner anything went wrong.
 */
export function prepareChallengeShare(
  word: string,
  issue: () => Promise<ShareChallengeTicket>,
  timeoutMs = SHARE_PREPARE_TIMEOUT_MS,
): Promise<SharePayload> {
  const fallback: SharePayload = { path: DEFAULT_SHARE_PATH }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), timeoutMs)
    issue().then(
      ticket => resolve(challengeSharePayload(word, ticket)),
      () => resolve(fallback),
    ).finally(() => clearTimeout(timer))
  })
}

export function challengeAnswer(question: ChallengeQuestion, choiceId: string): ShareChallengeAnswer {
  return question.questionType === 'true-false.v1'
    ? { kind: 'trueFalse', value: choiceId === 'true' }
    : { kind: 'singleChoice', selectedOptionId: choiceId }
}

export interface ChallengeWordbookSource {
  title: string
  coverUrl: string
  thumbnailUrl?: string
  vocabularyTotal: number
  accessTier?: 'free' | 'paid'
  trialWordCount?: number | null
  learnable?: 'all' | 'trial'
}

export interface ChallengeWordbookBar {
  title: string
  coverUrl: string
  /** A paid wordbook the friend has no entitlement for. */
  locked: boolean
  meta: string
}

/** Cover, name and what the friend can learn there; every number comes from the Server. */
export function challengeWordbookBar(wordbook: ChallengeWordbookSource): ChallengeWordbookBar {
  const locked = isTrialOnly(wordbook)
  return {
    title: wordbook.title,
    coverUrl: wordbook.thumbnailUrl || wordbook.coverUrl,
    locked,
    meta: locked ? `可试学前 ${wordbook.trialWordCount ?? 0} 个词` : `${wordbook.vocabularyTotal} 个词`,
  }
}

export interface ChallengeResultDialog {
  correct: boolean
  heading: string
  /** On a wrong answer, the correct choice by its letter as in practice, or 正确 / 错误 for true or false. */
  answer: string | null
  /** The share of answers this one beat, or that were wrong too; left out until the accuracy is known. */
  stat: { before: string, value: string, after: string, text: string } | null
}

/**
 * The result dialog (Client ADR 0044 §5, revised 2026-12-15). The heading always shows; the line
 * against everyone else needs the question's accuracy, which the server leaves out below 20 answers,
 * and is also left out when its share would read 0%.
 */
export function challengeResultDialog(
  correct: boolean,
  choices: Array<{ label: string, correct?: boolean }>,
  questionType: ChallengeQuestion['questionType'],
  questionAccuracy: number | null,
): ChallengeResultDialog {
  // The rest of the answers were wrong: the share a right answer beat, or a wrong one shares.
  const others = questionAccuracy === null ? 0 : 100 - questionAccuracy
  const stat = (before: string, after: string) => {
    const value = `${others}%`
    return others > 0 ? { before, value, after, text: `${before}${value}${after}` } : null
  }
  if (correct)
    return { correct, heading: '恭喜你，你答对了！', answer: null, stat: stat('超过 ', ' 的人') }
  const index = choices.findIndex(choice => choice.correct)
  const answer = index < 0
    ? null
    : questionType === 'true-false.v1'
      ? choices[index].label
      : String.fromCharCode(65 + index)
  return { correct, heading: '很遗憾，你答错了！', answer, stat: stat('没关系，有 ', ' 的人也答错了') }
}
