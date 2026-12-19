import type { LearningRemoteRequest } from '../src/data/learning'
import type { QuestionReportInput } from '../src/domain/question-report'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import { useQuestionReport } from '../src/composables/useQuestionReport'
import { createRemoteLearningRepository } from '../src/data/learning'
import { QuestionReportLimitError } from '../src/domain/question-report'

interface ContractFixture {
  name: string
  status: number
  body: { code?: string, message?: string, requestId?: string }
}

function fixture(name: string): ContractFixture {
  const fixtures = (JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: Array<ContractFixture> }).fixtures
  const found = fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`required Server fixture is missing: ${name}`)
  return found
}

function fixtureError(name: string) {
  const { status, body } = fixture(name)
  return new HttpRequestError({ kind: 'server', message: body.message ?? '', statusCode: status, code: body.code, requestId: body.requestId, response: body })
}

const question = { sessionId: 'session-1', questionId: 'question-2' }

function setup(submit: (input: QuestionReportInput) => Promise<void>) {
  let id = 0
  const onReported = vi.fn()
  const report = useQuestionReport({ submit, createId: () => `key-${++id}`, onReported })
  return { report, onReported }
}

describe('question report sheet state', () => {
  it('keeps submit disabled until a category is chosen', () => {
    const { report } = setup(vi.fn())
    report.openFor(question)
    expect(report.open.value).toBe(true)
    expect(report.canSubmit.value).toBe(false)
    report.chooseCategory('answer_wrong')
    expect(report.canSubmit.value).toBe(true)
  })

  it('closes, thanks the learner and marks only that question reported on success', async () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    const { report, onReported } = setup(submit)
    report.openFor(question)
    report.chooseCategory('question_problem')
    report.setNote('  B 选项也说得通  ')
    await report.submit()

    expect(submit).toHaveBeenCalledWith({ ...question, category: 'question_problem', note: 'B 选项也说得通', idempotencyKey: 'key-1' })
    expect(report.open.value).toBe(false)
    expect(onReported).toHaveBeenCalledOnce()
    expect(report.isReported(question)).toBe(true)
    expect(report.isReported({ ...question, questionId: 'question-3' })).toBe(false)

    report.openFor(question)
    expect(report.open.value).toBe(false)
  })

  it('requires a note for the other category only', () => {
    const { report } = setup(vi.fn())
    report.openFor(question)
    report.chooseCategory('other')
    expect(report.noteRequired.value).toBe(true)
    expect(report.canSubmit.value).toBe(false)
    report.setNote('   ')
    expect(report.canSubmit.value).toBe(false)
    report.setNote('题干和选项对不上')
    expect(report.canSubmit.value).toBe(true)
    report.setNote('')
    report.chooseCategory('answer_wrong')
    expect(report.noteRequired.value).toBe(false)
    expect(report.canSubmit.value).toBe(true)
  })

  it('sends a whitespace-only note as no note', async () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    const { report } = setup(submit)
    report.openFor(question)
    report.chooseCategory('translation_wrong')
    report.setNote('   ')
    await report.submit()
    expect(submit.mock.calls[0]![0].note).toBeNull()
  })

  it('keeps the draft after a failure and retries with the same idempotency key', async () => {
    const submit = vi.fn()
      .mockRejectedValueOnce(new HttpRequestError({ kind: 'network', message: 'offline' }))
      .mockResolvedValueOnce(undefined)
    const { report } = setup(submit)
    report.openFor(question)
    report.chooseCategory('translation_wrong')
    report.setNote('翻译漏了一句')
    await report.submit()

    expect(report.open.value).toBe(true)
    expect(report.failure.value).toBe('failed')
    expect(report.category.value).toBe('translation_wrong')
    expect(report.note.value).toBe('翻译漏了一句')
    expect(report.canSubmit.value).toBe(true)

    await report.submit()
    expect(submit.mock.calls.map(call => call[0].idempotencyKey)).toEqual(['key-1', 'key-1'])
    expect(report.isReported(question)).toBe(true)
  })

  it('uses a new idempotency key once the submission changes', async () => {
    const submit = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined)
    const { report } = setup(submit)
    report.openFor(question)
    report.chooseCategory('answer_wrong')
    await report.submit()
    report.setNote('正确答案应该是 C')
    expect(report.failure.value).toBeNull()
    await report.submit()
    expect(submit.mock.calls.map(call => call[0].idempotencyKey)).toEqual(['key-1', 'key-2'])
  })

  it('stops submitting at the daily limit but keeps the sheet open', async () => {
    const submit = vi.fn().mockRejectedValue(new QuestionReportLimitError())
    const { report, onReported } = setup(submit)
    report.openFor(question)
    report.chooseCategory('answer_wrong')
    await report.submit()

    expect(report.open.value).toBe(true)
    expect(report.failure.value).toBe('limit')
    expect(report.canSubmit.value).toBe(false)
    report.chooseCategory('other')
    expect(report.canSubmit.value).toBe(false)
    expect(onReported).not.toHaveBeenCalled()
    expect(report.isReported(question)).toBe(false)
  })

  it('cannot be closed or edited while a submission is in flight', async () => {
    let resolve!: () => void
    const { report } = setup(() => new Promise<void>((done) => {
      resolve = done
    }))
    report.openFor(question)
    report.chooseCategory('answer_wrong')
    const pending = report.submit()

    expect(report.submitting.value).toBe(true)
    expect(report.canSubmit.value).toBe(false)
    report.close()
    report.chooseCategory('other')
    report.setNote('changed')
    expect(report.open.value).toBe(true)
    expect(report.category.value).toBe('answer_wrong')
    expect(report.note.value).toBe('')

    resolve()
    await pending
    expect(report.open.value).toBe(false)
  })

  it('does not open without a current session question', () => {
    const { report } = setup(vi.fn())
    report.openFor(null)
    expect(report.open.value).toBe(false)
  })
})

describe('remote question report', () => {
  function remote(response: () => Promise<unknown>) {
    const requests: LearningRemoteRequest[] = []
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        requests.push(request)
        return await response() as Response
      },
    })
    return { repository, requests }
  }

  const input: QuestionReportInput = { ...question, category: 'answer_wrong', note: null, idempotencyKey: 'key-1' }

  it('posts the category, the optional note and the caller idempotency key', async () => {
    const { repository, requests } = remote(async () => fixture('question-report-created').body)
    await repository.reportQuestionProblem!(input)
    await repository.reportQuestionProblem!({ ...input, note: 'B 也说得通' })

    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/api/v1/training-sessions/session-1/questions/question-2/reports',
        headers: { 'Idempotency-Key': 'key-1' },
        body: { category: 'answer_wrong' },
      },
      expect.objectContaining({ body: { category: 'answer_wrong', note: 'B 也说得通' } }),
    ])
  })

  it('accepts an already open report as success', async () => {
    const { repository } = remote(async () => fixture('question-report-already-open').body)
    await expect(repository.reportQuestionProblem!(input)).resolves.toBeUndefined()
  })

  it('maps the daily limit and passes other errors through', async () => {
    await expect(remote(async () => {
      throw fixtureError('question-report-limit-reached')
    }).repository.reportQuestionProblem!(input)).rejects.toBeInstanceOf(QuestionReportLimitError)

    await expect(remote(async () => {
      throw fixtureError('question-report-question-not-found')
    }).repository.reportQuestionProblem!(input)).rejects.toMatchObject({ code: 'QUESTION_NOT_FOUND' })
  })
})
