import type { LearningRemoteRequest } from '../src/data/learning'
import type { ShareChallenge, ShareChallengeResult } from '../src/domain/share-challenge'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import { useShareChallenge } from '../src/composables/useShareChallenge'
import { createRemoteLearningRepository } from '../src/data/learning'
import { projectSessionQuestion } from '../src/domain/session-presentation'
import {
  challengeResultDialog,
  challengeWordbookBar,
  OwnShareChallengeError,
  prepareChallengeShare,
  ShareChallengeNotFoundError,
  ShareChallengeUnavailableError,
} from '../src/domain/share-challenge'

interface ContractFixture {
  name: string
  status: number
  body: Record<string, any>
}

function fixture(name: string): ContractFixture {
  const fixtures = (JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: ContractFixture[] }).fixtures
  const found = fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`required Server fixture is missing: ${name}`)
  return found
}

function fixtureError(name: string) {
  const { status, body } = fixture(name)
  return new HttpRequestError({ kind: 'server', message: body.message ?? '', statusCode: status, code: body.code, requestId: body.requestId, response: body })
}

function remote(respond: (request: LearningRemoteRequest) => unknown) {
  const requests: LearningRemoteRequest[] = []
  const repository = createRemoteLearningRepository({
    request: async <Response>(request: LearningRemoteRequest) => {
      requests.push(request)
      return await respond(request) as Response
    },
  })
  return { repository, requests }
}

const available = fixture('share-challenge-available').body.challenge
const answered = fixture('share-challenge-answered-correct').body.result

describe('share challenge repository', () => {
  it('issues a token for a session question, with or without the card picture', async () => {
    const issued = remote(() => fixture('share-challenge-issued').body)
    await expect(issued.repository.issueShareChallenge!({ sessionId: 's-1', questionId: 'q-2' })).resolves.toEqual({
      token: 'q8Zt3vN0bW1yR4cK7mXp2A',
      imageUrl: expect.stringMatching(/^https:/),
    })
    expect(issued.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/training-sessions/s-1/questions/q-2/share-challenge' })
    expect(issued.requests[0]!.headers?.['Idempotency-Key']).toBeTruthy()

    const existing = remote(() => fixture('share-challenge-existing').body)
    await expect(existing.repository.issueShareChallenge!({ sessionId: 's-1', questionId: 'q-2' })).resolves.toEqual({ token: 'q8Zt3vN0bW1yR4cK7mXp2A', imageUrl: null })
  })

  it('reads an available question without its solution, or only the wordbook once it left the release', async () => {
    const { repository, requests } = remote(() => fixture('share-challenge-available').body)
    const challenge = await repository.getShareChallenge!('q8Zt3vN0bW1yR4cK7mXp2A')
    expect(requests[0]).toMatchObject({ method: 'GET', path: '/api/v1/share-challenges/q8Zt3vN0bW1yR4cK7mXp2A' })
    expect(challenge).toMatchObject({
      status: 'available',
      wordbookId: available.wordbookId,
      sharedByMe: false,
      word: { word: available.word, phonetics: { us: available.pronunciation.us, usAudioAssetId: available.pronunciation.usAudioAssetId } },
    })
    expect(challenge.status === 'available' && 'solution' in challenge.question).toBe(false)

    const gone = remote(() => fixture('share-challenge-release-changed').body)
    await expect(gone.repository.getShareChallenge!('t')).resolves.toEqual({ status: 'unavailable', wordbookId: available.wordbookId })

    const missing = remote(() => {
      throw fixtureError('share-challenge-not-found')
    })
    await expect(missing.repository.getShareChallenge!('t')).rejects.toBeInstanceOf(ShareChallengeNotFoundError)
  })

  it('answers with the caller key and maps the own-share and changed-release refusals', async () => {
    const { repository, requests } = remote(() => fixture('share-challenge-answered-correct').body)
    const answer = { kind: 'singleChoice' as const, selectedOptionId: answered.question.solution.answer.optionId }
    const result = await repository.answerShareChallenge!({ token: 't', answer, idempotencyKey: 'key-1' })
    expect(requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/share-challenges/t/answers', body: { answer }, headers: { 'Idempotency-Key': 'key-1' } })
    expect(result).toMatchObject({ correct: true, questionAccuracy: answered.questionAccuracy, wordbookId: answered.wordbookId })
    expect(typeof result.questionAccuracy).toBe('number')
    expect(result.question.solution).toBeTruthy()

    const below = remote(() => fixture('share-challenge-answered-below-accuracy-threshold').body)
    expect((await below.repository.answerShareChallenge!({ token: 't', answer, idempotencyKey: 'k' })).questionAccuracy).toBeNull()
    const replayed = remote(() => {
      const { questionAccuracy: _absent, ...legacy } = fixture('share-challenge-answered-correct').body.result
      return { ...fixture('share-challenge-answered-correct').body, result: legacy }
    })
    expect((await replayed.repository.answerShareChallenge!({ token: 't', answer, idempotencyKey: 'k' })).questionAccuracy).toBeNull()

    const own = remote(() => {
      throw fixtureError('share-challenge-own-answer')
    })
    await expect(own.repository.answerShareChallenge!({ token: 't', answer, idempotencyKey: 'k' })).rejects.toBeInstanceOf(OwnShareChallengeError)

    const changed = remote(() => {
      throw fixtureError('share-challenge-answer-unavailable')
    })
    await expect(changed.repository.answerShareChallenge!({ token: 't', answer, idempotencyKey: 'k' })).rejects.toMatchObject({
      constructor: ShareChallengeUnavailableError,
      wordbookId: answered.wordbookId,
    })
  })
})

describe('sending a question to a friend', () => {
  it('titles the card with the word and links the challenge page with the token and picture', async () => {
    await expect(prepareChallengeShare('prized', async () => ({ token: 'abc_1', imageUrl: 'https://img/1.png' }))).resolves.toEqual({
      title: '这里的 prized 是什么意思？',
      path: '/pages/challenge/index?token=abc_1',
      imageUrl: 'https://img/1.png',
    })
    await expect(prepareChallengeShare('prized', async () => ({ token: 'abc_1', imageUrl: null }))).resolves.not.toHaveProperty('imageUrl')
  })

  it('sends the learn home without an error when the token fails or is late', async () => {
    await expect(prepareChallengeShare('prized', () => Promise.reject(new Error('offline')))).resolves.toEqual({ path: '/pages/index' })
    vi.useFakeTimers()
    const late = prepareChallengeShare('prized', () => new Promise(() => {}))
    vi.advanceTimersByTime(2500)
    await expect(late).resolves.toEqual({ path: '/pages/index' })
    vi.useRealTimers()
  })
})

function challengeFixture(overrides: Partial<Extract<ShareChallenge, { status: 'available' }>> = {}): ShareChallenge {
  const { word, pronunciation, ...rest } = structuredClone(available)
  return { ...rest, word: { word, phonetics: pronunciation }, ...overrides }
}

function setup(read: () => Promise<ShareChallenge>, answer: () => Promise<ShareChallengeResult>) {
  let id = 0
  const answerSpy = vi.fn(answer)
  const state = useShareChallenge({ read, answer: answerSpy, createId: () => `key-${++id}` })
  return { state, answerSpy }
}

describe('challenge page', () => {
  const result: ShareChallengeResult = { correct: false, questionAccuracy: null, wordbookId: answered.wordbookId, question: answered.question }

  it('answers once and then shows the result', async () => {
    const { state, answerSpy } = setup(async () => challengeFixture(), async () => result)
    await state.load('t')
    expect(state.status.value).toBe('ready')
    expect(state.locked.value).toBe(false)
    await state.choose('opt-b')
    expect(answerSpy).toHaveBeenCalledWith({ token: 't', answer: { kind: 'singleChoice', selectedOptionId: 'opt-b' }, idempotencyKey: 'key-1' })
    expect(state.result.value).toEqual(result)
    expect(state.locked.value).toBe(true)
    await state.choose('opt-c')
    expect(answerSpy).toHaveBeenCalledOnce()
  })

  it('reuses the key when the same choice is retried after a failure', async () => {
    const answer = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(result)
    const { state, answerSpy } = setup(async () => challengeFixture(), answer)
    await state.load('t')
    expect(await state.choose('opt-b')).toBe(false)
    expect(state.selectedChoiceId.value).toBeNull()
    expect(await state.choose('opt-b')).toBe(true)
    expect(answerSpy.mock.calls.map(call => (call as any)[0].idempotencyKey)).toEqual(['key-1', 'key-1'])
  })

  it('locks the sharer out of their own question, from the read or from the refusal', async () => {
    const shared = setup(async () => challengeFixture({ sharedByMe: true }), async () => result)
    await shared.state.load('t')
    expect(shared.state.own.value).toBe(true)
    await shared.state.choose('opt-b')
    expect(shared.answerSpy).not.toHaveBeenCalled()

    const refused = setup(async () => challengeFixture(), () => Promise.reject(new OwnShareChallengeError()))
    await refused.state.load('t')
    expect(await refused.state.choose('opt-b')).toBe(true)
    expect(refused.state.own.value).toBe(true)
    expect(refused.state.selectedChoiceId.value).toBeNull()
  })

  it('leads to the wordbook when the question left the release, and says when the link is unknown', async () => {
    const gone = setup(async () => ({ status: 'unavailable', wordbookId: 'wb-1' }), async () => result)
    await gone.state.load('t')
    expect([gone.state.status.value, gone.state.wordbookId.value]).toEqual(['unavailable', 'wb-1'])

    const changed = setup(async () => challengeFixture(), () => Promise.reject(new ShareChallengeUnavailableError(null)))
    await changed.state.load('t')
    await changed.state.choose('opt-b')
    expect([changed.state.status.value, changed.state.wordbookId.value]).toEqual(['unavailable', available.wordbookId])

    const missing = setup(() => Promise.reject(new ShareChallengeNotFoundError()), async () => result)
    await missing.state.load('t')
    expect(missing.state.status.value).toBe('missing')
  })

  it('words the result dialog, with the line against everyone else once the accuracy is known', () => {
    const choice = projectSessionQuestion(answered.question, true)
    const letter = String.fromCharCode(65 + choice.choices.findIndex(item => item.correct))
    const trueFalse = [{ label: '正确', correct: false }, { label: '错误', correct: true }]

    expect(challengeResultDialog(true, choice.choices, choice.questionType, null))
      .toEqual({ correct: true, heading: '恭喜你，你答对了！', answer: null, stat: null })
    expect(challengeResultDialog(true, choice.choices, choice.questionType, 70))
      .toEqual({ correct: true, heading: '恭喜你，你答对了！', answer: null, stat: { before: '超过 ', value: '30%', after: ' 的人', text: '超过 30% 的人' } })
    expect(challengeResultDialog(false, choice.choices, choice.questionType, 38))
      .toEqual({ correct: false, heading: '很遗憾，你答错了！', answer: letter, stat: { before: '没关系，有 ', value: '62%', after: ' 的人也答错了', text: '没关系，有 62% 的人也答错了' } })
    expect(challengeResultDialog(false, choice.choices, choice.questionType, 0)?.stat?.text).toBe('没关系，有 100% 的人也答错了')
    expect(challengeResultDialog(false, trueFalse, 'true-false.v1', null))
      .toEqual({ correct: false, heading: '很遗憾，你答错了！', answer: '错误', stat: null })
    // A share that rounds to 0% is left out rather than shown.
    expect(challengeResultDialog(true, choice.choices, choice.questionType, 100).stat).toBeNull()
  })

  it('shows the trial count for a locked paid wordbook and the word count otherwise', () => {
    const book = { title: '托福核心词汇', coverUrl: 'c', thumbnailUrl: 't', vocabularyTotal: 1860 }
    expect(challengeWordbookBar(book)).toEqual({ title: '托福核心词汇', coverUrl: 't', locked: false, meta: '1860 个词' })
    expect(challengeWordbookBar({ ...book, accessTier: 'paid', trialWordCount: 12, learnable: 'trial' })).toMatchObject({ locked: true, meta: '可试学前 12 个词' })
    expect(challengeWordbookBar({ ...book, accessTier: 'paid', trialWordCount: 12, learnable: 'all' }).locked).toBe(false)
  })
})
