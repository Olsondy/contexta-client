import type { LearningDataFacade } from '../src/data/learning/facade'
import type { TrainingSession } from '../src/data/learning/models'
import type { ResumeEntry } from '../src/domain/resume'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { progressDrawerCount } from '../src/composables/progressDrawer'
import { useSessionProgressDrawer } from '../src/composables/useSessionProgressDrawer'

const entry = (word: string, lastActivityAt: string): ResumeEntry => ({ wordbookId: 'toefl', word, purpose: 'practice', handled: 1, total: 4, lastActivityAt })
const session = (word: string) => ({ wordbookId: 'toefl', word, purpose: 'review', answeredQuestionCount: 2, questionTotal: 6, completed: false, updatedAt: '2026-11-30T08:00:00.000Z' }) as TrainingSession

async function flush() {
  for (let i = 0; i < 4; i++)
    await Promise.resolve()
  await nextTick()
}

describe('progress drawer on the practice page', () => {
  beforeEach(() => {
    progressDrawerCount.value = null
  })

  it('pins the group in hand and lists only the other ones', async () => {
    const list = vi.fn().mockResolvedValue([entry('abandon', '2026-11-30T07:00:00.000Z'), entry('prized', '2026-11-30T06:00:00.000Z')])
    const drawer = useSessionProgressDrawer({ learning: { listResumeEntries: list } as unknown as LearningDataFacade, owner: ref('a'), session: ref(session('abandon')) })
    await flush()
    expect(drawer.current.value).toMatchObject({ word: 'abandon', purpose: 'review', handled: 2, total: 6 })
    expect(drawer.sections.value.flatMap(section => section.entries.map(item => item.word))).toEqual(['prized'])
    expect(drawer.count.value).toBe(2)
  })

  it('counts the group in hand when the list does not have it yet', async () => {
    const list = vi.fn().mockResolvedValue([entry('prized', '2026-11-30T06:00:00.000Z')])
    const drawer = useSessionProgressDrawer({ learning: { listResumeEntries: list } as unknown as LearningDataFacade, owner: ref('a'), session: ref(session('abandon')) })
    await flush()
    expect(drawer.count.value).toBe(2)
  })

  it('reloads when opened and ignores a list that arrives for another account', async () => {
    let resolve!: (value: ResumeEntry[]) => void
    const list = vi.fn()
      .mockResolvedValue([])
      .mockResolvedValueOnce([])
      .mockImplementationOnce(() => new Promise<ResumeEntry[]>((done) => { resolve = done }))
    const owner = ref<string | null>('a')
    const drawer = useSessionProgressDrawer({ learning: { listResumeEntries: list } as unknown as LearningDataFacade, owner, session: ref(session('abandon')) })
    await flush()
    drawer.toggle()
    expect(drawer.open.value).toBe(true)
    expect(list).toHaveBeenCalledTimes(2)
    owner.value = 'b'
    resolve([entry('prized', '2026-11-30T06:00:00.000Z')])
    await flush()
    expect(drawer.sections.value).toEqual([])
    drawer.close()
    expect(drawer.open.value).toBe(false)
  })
})
