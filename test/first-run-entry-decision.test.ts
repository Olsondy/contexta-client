import { beforeEach, describe, expect, it, vi } from 'vitest'

// Decided: goal plan and wordbook list both read from the signed-in source.
function decided(onboarding: string | null, activeWordbookId: string | null = 'toefl') {
  return {
    goalPlanReady: true,
    goalPlan: onboarding ? { onboarding } : null,
    wordbooksReady: true,
    wordbooks: [{ id: 'toefl' }],
    activeWordbookId,
  }
}
const unknown = () => ({ goalPlanReady: false, goalPlan: null, wordbooksReady: false, wordbooks: [], activeWordbookId: null })

const state = vi.hoisted(() => ({
  owner: 'a',
  snapshot: {} as Record<string, unknown>,
  bound: true,
  seen: false,
  bootstrap: vi.fn(),
  loadGoalPlan: vi.fn(),
  loadWordbooks: vi.fn(),
  navigate: vi.fn(),
}))

vi.mock('@/data/learning', () => ({
  useLearningData: () => ({ getSnapshot: () => state.snapshot, loadGoalPlan: state.loadGoalPlan, loadWordbooks: state.loadWordbooks }),
}))
vi.mock('@/services/application-bootstrap', () => ({
  bootstrapApplication: state.bootstrap,
  isLearningSourceBound: () => state.bound,
}))
vi.mock('@/stores/account', () => ({
  useAccountStore: () => ({ currentAccount: { value: { id: state.owner } } }),
}))

async function load(introDone = true) {
  const entry = await import('@/services/first-run-entry')
  const intro = await import('@/services/brand-intro')
  if (introDone)
    intro.finishBrandIntro()
  return { ...entry, finishBrandIntro: intro.finishBrandIntro }
}
/** Reads succeed and reveal this decision. */
function readsReveal(next: Record<string, unknown>) {
  state.bootstrap.mockImplementation(async () => {
    state.bound = true
  })
  state.loadGoalPlan.mockImplementation(async () => {
    state.snapshot = next
  })
}

describe('app entry decision', () => {
  beforeEach(() => {
    vi.resetModules()
    state.owner = 'a'
    state.snapshot = unknown()
    state.bound = false
    state.seen = false
    state.navigate.mockReset().mockImplementation((options: { success?: () => void }) => options.success?.())
    state.bootstrap.mockReset().mockResolvedValue(undefined)
    state.loadGoalPlan.mockReset().mockResolvedValue(undefined)
    state.loadWordbooks.mockReset().mockResolvedValue(undefined)
    vi.stubGlobal('uni', { getStorageSync: () => state.seen, setStorageSync: () => {}, navigateTo: state.navigate })
  })

  it('reads both facts after sign-in, keeps pages gated meanwhile, then opens onboarding', async () => {
    // The device saw the old onboarding; the Server still requires the questionnaire.
    state.seen = true
    readsReveal(decided('required'))
    const { checkFirstRunEntry, isFirstRunDeciding } = await load()
    checkFirstRunEntry('a')
    expect(isFirstRunDeciding('a')).toBe(true)
    await vi.waitFor(() => expect(state.navigate).toHaveBeenCalledOnce())
    expect(state.navigate.mock.calls[0][0].url).toBe('/pages/onboarding/index')
    expect(state.bootstrap).toHaveBeenCalledOnce()
    expect(state.loadGoalPlan).toHaveBeenCalledOnce()
    expect(state.loadWordbooks).toHaveBeenCalledOnce()
  })

  it('does not trust a plan read before sign-in', async () => {
    state.snapshot = decided(null)
    state.seen = true
    readsReveal(decided('required'))
    const { checkFirstRunEntry } = await load()
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(state.navigate).toHaveBeenCalledOnce())
    expect(state.navigate.mock.calls[0][0].url).toBe('/pages/onboarding/index')
  })

  it('releases the pages when nothing is needed', async () => {
    readsReveal(decided('completed'))
    const { checkFirstRunEntry, isFirstRunDeciding } = await load()
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(isFirstRunDeciding('a')).toBe(false))
    expect(state.navigate).not.toHaveBeenCalled()
  })

  it('opens the first wordbook choice from the same decision', async () => {
    readsReveal(decided('completed', null))
    const { checkFirstRunEntry } = await load()
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(state.navigate).toHaveBeenCalledOnce())
    expect(state.navigate.mock.calls[0][0].url).toBe('/pages/wordbooks/index?entry=first-run')
  })

  it('treats a failed or timed-out read as unknown: gate with retry, never the pages', async () => {
    state.bootstrap.mockRejectedValueOnce(new Error('timeout'))
    const { checkFirstRunEntry, isFirstRunDeciding, isFirstRunFailed } = await load()
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(isFirstRunFailed('a')).toBe(true))
    expect(isFirstRunDeciding('a')).toBe(false)
    expect(state.navigate).not.toHaveBeenCalled()
    readsReveal(decided('required'))
    checkFirstRunEntry('a')
    expect(isFirstRunFailed('a')).toBe(false)
    expect(isFirstRunDeciding('a')).toBe(true)
    await vi.waitFor(() => expect(state.navigate).toHaveBeenCalledOnce())
  })

  it('keeps a wordbook read failure from letting the pages through', async () => {
    state.loadWordbooks.mockRejectedValueOnce(new Error('timeout'))
    readsReveal(decided('completed'))
    const { checkFirstRunEntry, isFirstRunFailed } = await load()
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(isFirstRunFailed('a')).toBe(true))
  })

  it('reads once however often it is asked while the read is in flight', async () => {
    readsReveal(decided('required'))
    const { checkFirstRunEntry } = await load()
    checkFirstRunEntry('a')
    checkFirstRunEntry('a')
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(state.navigate).toHaveBeenCalledOnce())
    expect(state.bootstrap).toHaveBeenCalledOnce()
  })

  it('waits for the brand intro before navigating, with the pages gated', async () => {
    readsReveal(decided('required'))
    const { checkFirstRunEntry, isFirstRunDeciding, finishBrandIntro } = await load(false)
    checkFirstRunEntry('a')
    await vi.waitFor(() => expect(state.loadGoalPlan).toHaveBeenCalled())
    await Promise.resolve()
    expect(state.navigate).not.toHaveBeenCalled()
    expect(isFirstRunDeciding('a')).toBe(true)
    finishBrandIntro()
    expect(state.navigate).toHaveBeenCalledOnce()
  })

  it('keeps the pages covered while onboarding opens, until one shows again', async () => {
    state.snapshot = decided('required')
    state.bound = true
    const { checkFirstRunEntry, isFirstRunDeciding, releaseFirstRunGate } = await load()
    checkFirstRunEntry('a')
    expect(state.navigate).toHaveBeenCalledOnce()
    expect(isFirstRunDeciding('a')).toBe(true)
    releaseFirstRunGate('a')
    expect(isFirstRunDeciding('a')).toBe(false)
  })

  it('releases the gate at once when the page cannot be opened', async () => {
    state.snapshot = decided('required')
    state.bound = true
    state.navigate.mockImplementation((options: { fail?: () => void }) => options.fail?.())
    const { checkFirstRunEntry, isFirstRunDeciding } = await load()
    checkFirstRunEntry('a')
    expect(isFirstRunDeciding('a')).toBe(false)
  })

  it('decides a later show from loaded data without another read', async () => {
    state.snapshot = decided('completed')
    state.bound = true
    const { checkFirstRunEntry, isFirstRunDeciding } = await load()
    checkFirstRunEntry('a')
    expect(isFirstRunDeciding('a')).toBe(false)
    expect(state.bootstrap).not.toHaveBeenCalled()
  })

  it('does not open a previous account’s onboarding after a switch', async () => {
    readsReveal(decided('required'))
    const { checkFirstRunEntry, isFirstRunDeciding } = await load()
    checkFirstRunEntry('a')
    state.owner = 'b'
    await vi.waitFor(() => expect(isFirstRunDeciding('a')).toBe(false))
    expect(state.navigate).not.toHaveBeenCalled()
  })
})
