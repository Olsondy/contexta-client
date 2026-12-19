import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDailyGoalEditor } from '@/composables/useDailyGoalEditor'
import { dismissToast, toastMessage } from '@/services/toast'

function createLearning(options: { growthReady?: boolean, fail?: boolean } = {}) {
  let release: (() => void) | undefined
  const learning = {
    getSnapshot: vi.fn(() => ({ growthReady: options.growthReady ?? true })),
    loadGrowth: vi.fn(async () => ({})),
    setDailyGoal: vi.fn((_goal: number | null) => new Promise<void>((resolve, reject) => {
      release = () => options.fail ? reject(new Error('offline')) : resolve()
    })),
  }
  return { learning, settle: () => release?.() }
}

describe('daily goal editor', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    dismissToast()
    vi.useRealTimers()
  })

  it('saves through the facade, closes and confirms in words', async () => {
    const { learning, settle } = createLearning()
    const editor = useDailyGoalEditor(learning as never)
    editor.openEditor()

    const saving = editor.save(10)
    expect(editor.saving.value).toBe(true)
    settle()
    await saving

    expect(learning.setDailyGoal).toHaveBeenCalledWith(10)
    expect(editor.open.value).toBe(false)
    expect(toastMessage.value?.text).toBe('每天 10 题')
  })

  it('closes a goal with null', async () => {
    const { learning, settle } = createLearning()
    const editor = useDailyGoalEditor(learning as never)
    editor.openEditor()
    const saving = editor.save(null)
    settle()
    await saving

    expect(learning.setDailyGoal).toHaveBeenCalledWith(null)
    expect(toastMessage.value?.text).toBe('已关闭每日目标')
  })

  it('keeps the drawer open with an error when saving fails, so the draft survives', async () => {
    const { learning, settle } = createLearning({ fail: true })
    const editor = useDailyGoalEditor(learning as never)
    editor.openEditor()
    const saving = editor.save(15)
    settle()
    await saving

    expect(editor.open.value).toBe(true)
    expect(editor.error.value).toBe('目标没有保存，请重试。')
    expect(toastMessage.value).toBeNull()
  })

  it('ignores a second save and a close while one is in flight', async () => {
    const { learning, settle } = createLearning()
    const editor = useDailyGoalEditor(learning as never)
    editor.openEditor()
    const saving = editor.save(10)
    void editor.save(20)
    editor.close()

    expect(learning.setDailyGoal).toHaveBeenCalledTimes(1)
    expect(editor.open.value).toBe(true)
    settle()
    await saving
  })

  it('loads the account overview when the page only has the completing event', () => {
    const { learning } = createLearning({ growthReady: false })
    useDailyGoalEditor(learning as never).openEditor()

    expect(learning.loadGrowth).toHaveBeenCalledTimes(1)
  })
  it('reads the account overview before saving when the page only had the completing event', async () => {
    const { learning, settle } = createLearning({ growthReady: false })
    const editor = useDailyGoalEditor(learning as never)
    const saving = editor.save(10)
    await Promise.resolve()
    await Promise.resolve()
    settle()
    await saving

    expect(learning.loadGrowth).toHaveBeenCalledTimes(1)
    expect(learning.setDailyGoal).toHaveBeenCalledWith(10)
  })

  it('lets a late reply from before an account switch leave the new drawer alone', async () => {
    const { learning, settle } = createLearning({ fail: true })
    const editor = useDailyGoalEditor(learning as never)
    editor.openEditor()
    const stale = editor.save(10)
    editor.reset()
    editor.openEditor()
    settle()
    await stale

    expect(editor.open.value).toBe(true)
    expect(editor.error.value).toBe('')
    expect(editor.saving.value).toBe(false)
  })
})
