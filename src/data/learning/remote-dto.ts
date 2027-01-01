import type {
  AccountLevel,
  LearningActivitySummary,
  LearningBookmark,
  LearningProgress,
  LearningWordbook,
  OverallLearningActivitySummary,
  QuestionXpPreview,
  SessionLevelUp,
  TodaySummary,
  TrainingSession,
  TrainingSessionQuestion,
} from './models'
import type { ServerOperationResponse } from '@/api/generated/server-api'
import type {
  LearningQuestionV1,
  LearningWordTrack,
  WordFrequencyLevel,
} from '@/domain/learning-content'
import type { ResumableSession } from '@/domain/resume'
import type { LearningQuestion } from '@/types/session'
import { cloneLearningQuestion } from '@/domain/learning-content'

export type RemotePublicWordbook = ServerOperationResponse<'listPublicWordbooks'>['items'][number]
export type RemotePersonalWordbook = ServerOperationResponse<'listMyWordbooks'>['items'][number]
export type RemoteReleaseSummary = ServerOperationResponse<'listActiveReleaseItems'>['items'][number]
export type RemoteReleaseItem = ServerOperationResponse<'getReleaseItem'>
export type RemoteTrainingSession = ServerOperationResponse<'getTrainingSession'>['session']
export type RemoteLearningState = ServerOperationResponse<'getMyLearningState'>
export type RemoteBookmark = ServerOperationResponse<'listMyBookmarks'>['items'][number]
export type RemoteStatistics = ServerOperationResponse<'getMyStatistics'>

function partOfSpeechLabel(value: string): string {
  const labels: Record<string, string> = {
    adjective: 'adj.',
    adverb: 'adv.',
    conjunction: 'conj.',
    interjection: 'int.',
    noun: 'n.',
    preposition: 'prep.',
    pronoun: 'pron.',
    verb: 'v.',
  }
  return labels[value] ?? value
}

function splitSegments(segments: Array<{ type: 'text' | 'target', text: string }>) {
  const targetIndex = segments.findIndex(segment => segment.type === 'target')
  if (targetIndex < 0) {
    return {
      passageBefore: segments.map(segment => segment.text).join(''),
      highlightedText: '',
      passageAfter: '',
    }
  }
  return {
    passageBefore: segments.slice(0, targetIndex).map(segment => segment.text).join(''),
    highlightedText: segments[targetIndex].text,
    passageAfter: segments.slice(targetIndex + 1).map(segment => segment.text).join(''),
  }
}

function questionToLegacy(question: LearningQuestionV1): LearningQuestion {
  const passage = splitSegments(question.context.segments)
  if (question.questionType === 'true-false.v1') {
    const correct = question.solution.answer.value
    return {
      source: '非官方内容',
      ...passage,
      prompt: question.statement.en,
      promptTranslation: question.statement.zh,
      choices: [
        { id: 'true', label: '相符', translation: 'Yes', analysis: question.solution.explanationZh, correct },
        { id: 'false', label: '不符', translation: 'No', analysis: question.solution.explanationZh, correct: !correct },
      ],
      translation: question.context.translationZh,
      contextAnalysis: question.solution.explanationZh,
      closestDistractorChoiceId: correct ? 'false' : 'true',
      distractorComparison: {
        overview: question.solution.explanationZh,
        correctPoint: question.solution.explanationZh,
        distractorPoint: '该判断与题目语境不一致。',
        conclusion: correct ? '这句话符合原文。' : '这句话不符合原文。',
      },
    }
  }

  const analyses = new Map(question.solution.optionAnalyses.map(item => [item.optionId, item.explanationZh]))
  const comparison = question.solution.distractorComparison
  return {
    source: '非官方内容',
    ...passage,
    prompt: question.prompt.en,
    promptTranslation: question.prompt.zh,
    choices: question.options.map(option => ({
      id: option.optionId,
      label: option.text.en,
      translation: option.text.zh,
      analysis: analyses.get(option.optionId) ?? '',
      correct: option.optionId === question.solution.answer.optionId,
    })),
    translation: question.context.translationZh,
    contextAnalysis: question.solution.explanationZh,
    closestDistractorChoiceId: comparison.distractorOptionId,
    distractorComparison: {
      overview: comparison.overviewZh,
      correctPoint: comparison.correctPointZh,
      distractorPoint: comparison.distractorPointZh,
      conclusion: comparison.conclusionZh,
    },
  }
}

export function mapRemoteTodaySummary(dto: ServerOperationResponse<'getMyToday'>): TodaySummary {
  return {
    date: dto.date,
    handledQuestionCount: dto.handledQuestionCount,
    xpGranted: dto.xpGranted,
    pointsGranted: dto.pointsGranted,
    wordbooks: dto.wordbooks.map(wordbook => ({
      wordbookId: wordbook.wordbookId,
      name: wordbook.name,
      handledQuestionCount: wordbook.handledQuestionCount,
      completedWordCount: wordbook.completedWordCount,
      xpGranted: wordbook.xpGranted,
      pointsGranted: wordbook.pointsGranted,
      lastActivityAt: wordbook.lastActivityAt,
    })),
  }
}

/** Resumable sessions as plain facts; the choice of which one to continue belongs to the domain. */
export function mapRemoteResumableSessions(state: RemoteLearningState): ResumableSession[] {
  return state.resumableSessions.map(session => ({
    wordbookId: session.wordbookId,
    wordId: session.wordId,
    releaseItemId: session.releaseItemId,
    purpose: session.purpose,
    status: session.status,
    handledQuestionCount: session.handledQuestionCount,
    questionCount: session.questionCount,
    lastActivityAt: session.lastActivityAt,
  }))
}

export function mapRemoteWordbook(dto: RemotePublicWordbook | RemotePersonalWordbook): LearningWordbook {
  const learning = 'learning' in dto ? dto.learning : null
  return {
    id: dto.wordbookId,
    title: dto.titleZh,
    englishTitle: dto.titleEn,
    description: dto.description ?? '',
    coverUrl: dto.cover.url,
    thumbnailUrl: dto.cover.thumbnailUrl,
    completedWordCount: learning?.completedWordCount ?? 0,
    vocabularyTotal: dto.totalWordCount,
    hasLearningRecord: learning?.hasLearningHistory ?? false,
    lastLearnedAt: learning?.lastLearnedAt ?? null,
    ...(learning ? { firstLearnedAt: learning.firstLearnedAt, totalHandledQuestionCount: learning.totalHandledQuestionCount } : {}),
    releaseId: dto.releaseId,
    purposeCode: dto.purposeCode,
    purposeName: dto.purposeName,
    themeName: dto.themeName,
    availability: dto.availability,
    accessTier: dto.accessTier,
    trialWordCount: dto.trialWordCount,
    ...('access' in dto ? { learnable: dto.access.learnable, accessExpiresAt: dto.access.expiresAt } : {}),
  }
}

/** Senses as every word surface shows them; also used for locked words, which only have a summary. */
export function mapRemoteSenses(senses: Array<{ partOfSpeech: string, definitionZh: string }>) {
  return senses.map(sense => ({ partOfSpeech: partOfSpeechLabel(sense.partOfSpeech), meaning: sense.definitionZh }))
}

/** A word as the word list carries it; its reading, related words and questions are read with the card. */
export function mapRemoteReleaseSummary(
  dto: RemoteReleaseSummary,
  release: { releaseId: string, wordbookId: string },
): LearningWordTrack {
  const senses = mapRemoteSenses(dto.senses)
  return {
    releaseId: release.releaseId,
    releaseItemId: dto.releaseItemId,
    position: dto.position,
    wordId: dto.wordId,
    wordbookId: release.wordbookId,
    word: dto.word,
    phonetics: mapRemotePhonetics(dto.pronunciation),
    meaning: senses.map(sense => sense.meaning).join('；'),
    senses,
    relatedVocabulary: [],
    examCoverage: '非官方内容',
    ...(dto.learningPriority ? { learningPriority: dto.learningPriority as WordFrequencyLevel } : {}),
    contextCount: dto.questionCount,
    questionCompleted: 0,
    questionTotal: dto.questionCount,
    detail: 'pending',
    availability: 'available',
  }
}

function mapRemotePhonetics(pronunciation: RemoteReleaseItem['pronunciation']): LearningWordTrack['phonetics'] {
  return {
    uk: pronunciation.uk,
    us: pronunciation.us,
    ukAudioAssetId: pronunciation.ukAudioAssetId ?? null,
    usAudioAssetId: pronunciation.usAudioAssetId ?? null,
  }
}

export function mapRemoteReleaseItem(dto: RemoteReleaseItem): LearningWordTrack {
  const questions = dto.questions.map(question => cloneLearningQuestion(question))
  const firstQuestion = questions[0]
  if (!firstQuestion)
    throw new TypeError('Release Item must include at least one question')

  return {
    releaseId: dto.releaseId,
    releaseItemId: dto.releaseItemId,
    wordId: dto.wordId,
    wordbookId: dto.wordbookId,
    word: dto.word,
    phonetics: mapRemotePhonetics(dto.pronunciation),
    meaning: dto.senses.map(sense => sense.definitionZh).join('；'),
    senses: dto.senses.map(sense => ({
      partOfSpeech: partOfSpeechLabel(sense.partOfSpeech),
      meaning: sense.definitionZh,
    })),
    relatedVocabulary: (dto.relatedVocabulary ?? []).map(item => ({
      term: item.term,
      relation: item.relation,
      noteZh: item.noteZh,
    })),
    examCoverage: '非官方内容',
    ...(dto.learningPriority ? { learningPriority: dto.learningPriority as WordFrequencyLevel } : {}),
    contextCount: questions.length,
    questionCompleted: 0,
    questionTotal: questions.length,
    question: questionToLegacy(firstQuestion),
    cardReading: {
      audioAssetId: dto.cardReading.audioAssetId ?? null,
      title: dto.cardReading.title ? { ...dto.cardReading.title } : null,
      paragraphs: dto.cardReading.paragraphs.map(paragraph => ({
        ...paragraph,
        segments: paragraph.segments.map(segment => ({ ...segment })),
      })),
    },
    questions,
    availability: 'available',
  }
}

/** Copies the preview only when all of its fields are present; anything else means "unknown". */
export function mapXpPreview(preview: unknown): QuestionXpPreview | null {
  if (!preview || typeof preview !== 'object')
    return null
  const { base, correctBonus, claimedToday } = preview as Record<string, unknown>
  if (!isCount(base) || !isCount(correctBonus) || typeof claimedToday !== 'boolean')
    return null
  return { base, correctBonus, claimedToday }
}

/** Account level as reported by the Server; null when missing or malformed. */
export function mapAccountLevel(level: unknown): AccountLevel | null {
  if (!level || typeof level !== 'object')
    return null
  const { level: value, levelStartXp, nextLevelXp } = level as Record<string, unknown>
  if (!isCount(value) || value < 1 || !isCount(levelStartXp) || !(nextLevelXp === null || isCount(nextLevelXp)))
    return null
  return { level: value, levelStartXp, nextLevelXp }
}

export function mapSessionLevelUp(levelUp: unknown): SessionLevelUp | null {
  if (!levelUp || typeof levelUp !== 'object')
    return null
  const { from, to } = levelUp as Record<string, unknown>
  return isCount(from) && isCount(to) && to > from ? { from, to } : null
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function mapSessionQuestion(question: RemoteTrainingSession['questions'][number]): TrainingSessionQuestion {
  if (question.questionType === 'true-false.v1') {
    return {
      ...question,
      context: {
        ...question.context,
        audioAssetId: question.context.audioAssetId ?? null,
        segments: question.context.segments.map(segment => ({ ...segment })),
      },
      selectedAnswer: question.selectedAnswer ? { ...question.selectedAnswer } : null,
      xpPreview: mapXpPreview(question.xpPreview),
      statement: { ...question.statement },
      solution: {
        ...question.solution,
        answer: { ...question.solution.answer },
        evidence: question.solution.evidence.map(item => ({ ...item })),
      },
    }
  }
  return {
    ...question,
    context: {
      ...question.context,
      audioAssetId: question.context.audioAssetId ?? null,
      segments: question.context.segments.map(segment => ({ ...segment })),
    },
    selectedAnswer: question.selectedAnswer ? { ...question.selectedAnswer } : null,
    xpPreview: mapXpPreview(question.xpPreview),
    prompt: { ...question.prompt },
    options: question.options.map(option => ({ ...option, text: { ...option.text } })),
    solution: {
      ...question.solution,
      answer: { ...question.solution.answer },
      evidence: question.solution.evidence.map(item => ({ ...item })),
      optionAnalyses: question.solution.optionAnalyses.map(item => ({ ...item })),
      distractorComparison: { ...question.solution.distractorComparison },
    },
  }
}

export function mapRemoteTrainingSession(
  dto: RemoteTrainingSession,
  word: string,
  preferredQuestionId?: string,
): TrainingSession {
  // Review responses can retain original content positions (for example 3, 7).
  // Browsing and progress use the ordered subset of this session, starting at one.
  const questions = dto.questions.map((question, index) => ({ ...mapSessionQuestion(question), position: index + 1 }))
  const freshPending = questions.findIndex(question => question.state === 'pending' && !question.deferredAt)
  const pending = questions.findIndex(question => question.state === 'pending')
  const preferred = questions.findIndex(question => question.questionId === preferredQuestionId)
  const activeIndex = Math.max(0, preferred >= 0 ? preferred : freshPending >= 0 ? freshPending : pending >= 0 ? pending : questions.length - 1)
  const active = questions[activeIndex]
  const selected = active?.selectedAnswer
  const answer = active?.state === 'revealed'
    ? { mode: 'revealed' as const, choiceId: null, correct: false }
    : selected && 'selectedOptionId' in selected
      ? { mode: 'choice' as const, choiceId: selected.selectedOptionId, correct: active.correct === true }
      : selected && 'value' in selected
        ? { mode: 'choice' as const, choiceId: String(selected.value), correct: active.correct === true }
        : null

  return {
    sessionId: dto.sessionId,
    releaseId: dto.releaseId,
    releaseItemId: dto.releaseItemId,
    wordId: dto.wordId,
    version: dto.version,
    status: dto.status,
    purpose: dto.purpose,
    wordbookId: dto.wordbookId,
    word,
    questionNumber: activeIndex + 1,
    questionTotal: dto.questionCount,
    answeredQuestionCount: dto.handledQuestionCount,
    step: answer ? 'feedback' : 'question',
    answer,
    needsReview: dto.needsReviewCount > 0,
    completed: dto.status === 'completed',
    updatedAt: dto.updatedAt,
    questions,
  }
}

export function mapRemoteBookmark(dto: RemoteBookmark): LearningBookmark {
  return {
    wordId: dto.wordId,
    wordbookId: dto.contextWordbookId,
    word: dto.word,
    createdAt: dto.createdAt,
    contextAvailable: dto.contextAvailable,
  }
}

export function mapRemoteLearningProgress(state: RemoteLearningState, wordbookId: string): LearningProgress {
  const wordbook = state.wordbooks.find(item => item.wordbookId === wordbookId)
  return {
    wordbookId,
    completedWordCount: wordbook?.progress.completedWordCount ?? 0,
    vocabularyTotal: wordbook?.progress.totalWordCount ?? 0,
    words: [],
  }
}

export function mapRemoteStatistics(dto: RemoteStatistics): OverallLearningActivitySummary {
  return {
    from: dto.days[0]?.date ?? '',
    to: dto.days.at(-1)?.date ?? '',
    completedWordCount: dto.totalNewWordCount,
    days: dto.days.map(day => ({
      date: day.date,
      completedWordCount: day.newWordCount,
      handledQuestionCount: isCount(day.handledQuestionCount) ? day.handledQuestionCount : null,
      goalReached: typeof day.goalReached === 'boolean' ? day.goalReached : null,
    })),
    handledQuestionCount: isCount(dto.totalHandledQuestionCount) ? dto.totalHandledQuestionCount : null,
    goalReachedDayCount: isCount(dto.goalReachedDayCount) ? dto.goalReachedDayCount : null,
  }
}

export function mapRemoteActivity(dto: RemoteStatistics, wordbookId: string): LearningActivitySummary {
  return { wordbookId, ...mapRemoteStatistics(dto) }
}

export function isBadgeId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z][\w-]{0,99}$/i.test(value)
}

/**
 * Medals a non-learning command granted with this response. Replays return an empty list, and a
 * Server that predates the field omits it, so anything but an array means none.
 */
export function mapBadgesGranted(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(isBadgeId))] : []
}
