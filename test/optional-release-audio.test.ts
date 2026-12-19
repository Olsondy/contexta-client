import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { TrainingSession } from '../src/data/learning/models'
import type { PersistedLearningStateV1 } from '../src/data/learning/state'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  createFixtureLearningRepository,
  createLearningDataFacade,
  createMemoryLearningPersistence,
  mapRemoteReleaseItem,
} from '../src/data/learning'
import { hydrateLearningState, serializeLearningState } from '../src/data/learning/persistence'
import { mapRemoteTrainingSession } from '../src/data/learning/remote-dto'
import { cloneLearningWordTrack, getFixtureWordTrack, getTrackQuestions } from '../src/domain/learning-content'
import { projectSessionQuestion } from '../src/domain/session-presentation'

function fixture<Response>(name: string): Response {
  const { fixtures } = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as {
    fixtures: Array<{ name: string, body: unknown }>
  }
  const entry = fixtures.find(item => item.name === name)
  if (!entry)
    throw new Error(`Missing contract fixture: ${name}`)
  return entry.body as Response
}

function releaseItem() {
  return fixture<ServerOperationResponse<'getReleaseItem'>>('public-release-item-with-both-question-types')
}

function sessionResponse() {
  return fixture<ServerOperationResponse<'getTrainingSession'>>('authenticated-training-session')
}

function persistedSessionState(session: TrainingSession): PersistedLearningStateV1 {
  return {
    version: 1,
    activeWordbookId: 'toefl',
    sessions: { 'toefl:prized': session },
    progress: {
      ielts: { wordbookId: 'ielts', completedWordCount: 0, vocabularyTotal: 1, words: [] },
      toefl: { wordbookId: 'toefl', completedWordCount: 0, vocabularyTotal: 1, words: [] },
    },
    bookmarks: [],
    activity: { ielts: [], toefl: [] },
  }
}

describe('optional frozen release audio', () => {
  it.each([
    ['public-release-item-without-audio', 'training-session-without-audio', false],
    ['public-release-item-partial-audio', 'training-session-partial-audio', true],
  ] as const)('preserves the formal %s fixture through domain copies and Session restore', (releaseName, sessionName, partial) => {
    const track = cloneLearningWordTrack(mapRemoteReleaseItem(fixture(releaseName)))
    expect(track.phonetics.ukAudioAssetId).toBeNull()
    expect(track.phonetics.usAudioAssetId).toBe(partial ? 'a1000000-0000-4000-8000-000000000002' : null)
    expect(track.cardReading?.audioAssetId).toBeNull()
    const expectedContexts = [null, partial ? 'a1000000-0000-4000-8000-000000000005' : null]
    expect(getTrackQuestions(track).map(question => question.context.audioAssetId)).toEqual(expectedContexts)
    const response = fixture<ServerOperationResponse<'getTrainingSession'>>(sessionName)
    const session = mapRemoteTrainingSession(response.session, track.word)
    session.wordbookId = 'toefl'
    const state = persistedSessionState(session)
    const restored = hydrateLearningState(serializeLearningState(state), state).sessions['toefl:prized']
    expect(restored.releaseId).toBe(response.session.releaseId)
    expect(restored.questions?.map(question => question.context.audioAssetId)).toEqual(expectedContexts)
    expect(restored.questions?.map(question => question.questionType)).toEqual(['single-choice.v1', 'true-false.v1'])
  })

  it.each(['null', 'absent', 'partial'] as const)('maps %s audio independently without losing readable content', (mode) => {
    const dto = releaseItem()
    if (mode === 'absent') {
      delete dto.pronunciation.ukAudioAssetId
      delete dto.pronunciation.usAudioAssetId
      delete dto.cardReading.audioAssetId
      for (const question of dto.questions)
        delete question.context.audioAssetId
    }
    else {
      dto.pronunciation.ukAudioAssetId = null
      dto.pronunciation.usAudioAssetId = mode === 'partial' ? 'audio-us' : null
      dto.cardReading.audioAssetId = mode === 'partial' ? 'audio-reading' : null
      for (const [index, question] of dto.questions.entries())
        question.context.audioAssetId = mode === 'partial' && index === 0 ? 'audio-question-1' : null
    }

    const track = mapRemoteReleaseItem(dto)
    const copied = cloneLearningWordTrack(track)
    expect(copied.phonetics).toEqual({
      uk: dto.pronunciation.uk,
      us: dto.pronunciation.us,
      ukAudioAssetId: null,
      usAudioAssetId: mode === 'partial' ? 'audio-us' : null,
    })
    expect(copied.cardReading?.audioAssetId).toBe(mode === 'partial' ? 'audio-reading' : null)
    expect(getTrackQuestions(copied).map(question => question.context.audioAssetId))
      .toEqual(mode === 'partial' ? ['audio-question-1', null] : [null, null])
    expect(copied.cardReading?.paragraphs).toEqual(dto.cardReading.paragraphs)
    expect(copied.cardReading?.title).toEqual(dto.cardReading.title)
    for (const question of getTrackQuestions(copied)) {
      const presentation = projectSessionQuestion(question, true)
      expect(presentation.choices).toHaveLength(question.questionType === 'true-false.v1' ? 2 : question.options.length)
      expect(presentation.solution?.contextAnalysis).toBeTruthy()
    }
    // Transport objects and cloned content never share mutable text or asset identities.
    copied.phonetics.usAudioAssetId = 'another-audio'
    copied.cardReading!.paragraphs[0].segments[0].text = 'changed'
    copied.cardReading!.title!.en = 'changed title'
    copied.questions![0].context.audioAssetId = 'another-question-audio'
    expect(track.phonetics.usAudioAssetId).toBe(mode === 'partial' ? 'audio-us' : null)
    expect(track.cardReading!.paragraphs[0].segments[0].text).not.toBe('changed')
    expect(track.cardReading!.title!.en).not.toBe('changed title')
    expect(dto.questions[0].context.audioAssetId).not.toBe('another-question-audio')
  })

  it('normalizes older cached tracks without audio fields', () => {
    const oldTrack = getFixtureWordTrack('prized')
    delete oldTrack.phonetics.ukAudioAssetId
    delete oldTrack.phonetics.usAudioAssetId
    oldTrack.cardReading = { paragraphs: [{ segments: [{ type: 'text', text: 'Reading' }], translationZh: '阅读' }] }
    const restored = cloneLearningWordTrack(JSON.parse(JSON.stringify(oldTrack)))
    expect(restored.phonetics.ukAudioAssetId).toBeNull()
    expect(restored.phonetics.usAudioAssetId).toBeNull()
    expect(restored.cardReading?.audioAssetId).toBeNull()
    expect(restored.cardReading?.title).toBeNull()
    expect(getTrackQuestions(restored)[0].context.audioAssetId).toBeNull()
  })

  it.each(['null', 'absent', 'partial'] as const)('restores %s session audio through persistence for both question types', (mode) => {
    const response = sessionResponse()
    for (const [index, question] of response.session.questions.entries()) {
      if (mode === 'absent')
        delete question.context.audioAssetId
      else
        question.context.audioAssetId = mode === 'partial' && index === 0 ? 'frozen-session-audio' : null
    }
    const session = mapRemoteTrainingSession(response.session, 'prized')
    session.wordbookId = 'toefl'
    // Model a legacy persisted session as well as the normalized remote response.
    if (mode === 'absent') {
      for (const question of session.questions ?? [])
        delete question.context.audioAssetId
    }
    const state = persistedSessionState(session)
    const restored = hydrateLearningState(serializeLearningState(state), state)
    const questions = restored.sessions['toefl:prized'].questions!
    expect(questions.map(question => question.context.audioAssetId))
      .toEqual(mode === 'partial' ? ['frozen-session-audio', null] : [null, null])
    expect(questions.map(question => question.questionType)).toEqual(['single-choice.v1', 'true-false.v1'])
    questions[0].context.audioAssetId = 'changed-after-restore'
    expect(session.questions![0].context.audioAssetId).not.toBe('changed-after-restore')
  })

  it('keeps a cached Release with new audio separate from an older null-audio Session', async () => {
    const dto = releaseItem()
    dto.pronunciation.usAudioAssetId = 'new-us-audio'
    dto.cardReading.audioAssetId = 'new-reading-audio'
    for (const question of dto.questions)
      question.context.audioAssetId = 'new-question-audio'
    const track = mapRemoteReleaseItem(dto)
    const response = sessionResponse()
    for (const question of response.session.questions)
      question.context.audioAssetId = null
    response.session.releaseId = 'older-release'
    const oldSession = mapRemoteTrainingSession(response.session, track.word)
    const repository = createFixtureLearningRepository()
    vi.spyOn(repository, 'listWordTracks').mockResolvedValue([track])
    vi.spyOn(repository, 'getTrainingSession').mockResolvedValue(oldSession)
    const learning = createLearningDataFacade({ repository })
    await learning.loadLearning(track.wordbookId)
    await learning.startSession({ wordbookId: track.wordbookId, word: track.word })
    const snapshot = learning.getSnapshot()
    expect(snapshot.wordTracks[0].cardReading?.audioAssetId).toBe('new-reading-audio')
    expect(snapshot.session?.releaseId).toBe('older-release')
    expect(snapshot.session?.questions?.every(question => question.context.audioAssetId === null)).toBe(true)
    snapshot.wordTracks[0].cardReading!.audioAssetId = 'mutated-cache'
    snapshot.session!.questions![0].context.audioAssetId = 'borrowed-audio'
    expect(learning.getSnapshot().wordTracks[0].cardReading?.audioAssetId).toBe('new-reading-audio')
    expect(learning.getSnapshot().session?.questions?.[0].context.audioAssetId).toBeNull()
  })

  it('completes and bookmarks a word without audio or playback requests', async () => {
    const persistence = createMemoryLearningPersistence()
    const repository = createFixtureLearningRepository({ activeWordbookId: 'toefl', persistence })
    const learning = createLearningDataFacade({ repository })
    await learning.bootstrap()
    const session = await learning.startSession({ wordbookId: 'toefl', word: 'prized' })
    const question = session.questions![0]
    expect(question.context.audioAssetId).toBeNull()
    if (question.questionType !== 'single-choice.v1')
      throw new Error('Expected the frozen single-choice fixture')
    const outcome = await learning.answerSession({ choiceId: question.solution.answer.optionId })
    expect(outcome.session).toMatchObject({ completed: true, answer: { correct: true } })
    expect(learning.getSnapshot().progress?.words.find(word => word.word === 'prized')?.completed).toBe(true)
    await learning.toggleBookmark({ wordbookId: 'toefl', word: 'prized' })
    await learning.toggleBookmark({ wordbookId: 'toefl', word: 'prized' })
    expect(learning.getSnapshot().bookmarks.some(bookmark => bookmark.word === 'prized')).toBe(true)
    const restored = createFixtureLearningRepository({ persistence })
    expect((await restored.getTrainingSession({ wordbookId: 'toefl', word: 'prized' })).completed).toBe(true)
  })
})
