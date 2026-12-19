import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, ref, shallowRef, watch } from 'vue'
import { BADGE_DIALOG_EXIT_MS, createBadgeCelebrations } from '@/domain/badge-celebrations'
import { badgeCatalog } from './helpers/badges'

// Exercise the production composable; only account, facade and platform lifecycle are substituted.
const source = readFileSync('src/composables/useBadgeCelebrations.ts', 'utf8').replace(/^import .*$/gm, '')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => {
  cleanup.splice(0).forEach(dispose => dispose())
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  const account = { isAuthenticated: ref(true), privacyRequired: ref(false), currentAccount: ref({ id: 'account-a' }) }
  const learning = {
    getSnapshot: vi.fn(() => ({ growth: { badgeCatalog } })),
    refreshGrowth: vi.fn().mockResolvedValue({ growth: { badgeCatalog } }),
  }
  const runtime = runInNewContext(`${compiled}\ncreateRuntime()`, {
    exports: {},
    computed,
    ref,
    shallowRef,
    watch,
    effectScope: () => {
      const scope = effectScope(true)
      cleanup.push(() => scope.stop())
      return scope
    },
    createBadgeCelebrations,
    useAccountStore: () => account,
    useLearningData: () => learning,
    setTimeout,
  }) as ReturnType<typeof import('@/composables/useBadgeCelebrations')['useBadgeCelebrations']>
  runtime.setHost(Symbol('test-host'), true, true)
  return { runtime, learning, account }
}

describe('medal catalog refresh at the presentation checkpoint', () => {
  it('waits for post-event catalog metadata and displays a configured custom medal', async () => {
    const { runtime, learning } = setup()
    const custom = { ...badgeCatalog[0], id: 'custom-gold', name: '远行', description: '当前说明', material: 'gold' as const }
    let resolve!: (value: unknown) => void
    learning.refreshGrowth.mockReturnValue(new Promise(done => resolve = done))
    runtime.receiveEvent('account-a', { badgesGranted: [custom.id], replayed: false })
    const pending = runtime.presentPending()
    expect(runtime.state.value.open).toBe(false)
    resolve({ growth: { badgeCatalog: [custom] } })
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.state.value.open).toBe(true)
    expect(runtime.items.value).toEqual([custom])
    runtime.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await expect(pending).resolves.toBe(true)
  })

  it('uses confirmed cached metadata on failure and skips unavailable metadata without blocking', async () => {
    const { runtime, learning } = setup()
    learning.refreshGrowth.mockRejectedValue(new Error('unavailable'))
    runtime.receiveEvent('account-a', { badgesGranted: ['firstWordbookCompletion', 'missing'], replayed: false })
    const pending = runtime.presentPending()
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.items.value.map(item => item.id)).toEqual(['firstWordbookCompletion'])
    runtime.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await expect(pending).resolves.toBe(true)
    runtime.receiveEvent('account-a', { badgesGranted: ['another-missing'], replayed: false })
    await expect(runtime.presentPending()).resolves.toBe(true)
    expect(runtime.state.value.open).toBe(false)
  })

  it('keeps registration, historical catalog reads and replays silent', async () => {
    const { runtime, learning } = setup()
    runtime.receiveEvent('account-a', { badgesGranted: ['accountWelcome'], replayed: false })
    runtime.receiveEvent('account-a', { badgesGranted: ['firstWordbookCompletion'], replayed: true })
    await expect(runtime.presentPending()).resolves.toBe(true)
    expect(learning.refreshGrowth).not.toHaveBeenCalled()
    expect(runtime.items.value).toEqual([])
    expect(runtime.state.value.open).toBe(false)
  })

  it('rejects a late refresh even after switching away and back to the same account', async () => {
    const { runtime, learning, account } = setup()
    let resolve!: (value: unknown) => void
    learning.refreshGrowth.mockReturnValue(new Promise(done => resolve = done))
    runtime.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: false })
    const pending = runtime.presentPending()
    account.currentAccount.value = { id: 'account-b' }
    account.currentAccount.value = { id: 'account-a' }
    resolve({ growth: { badgeCatalog } })
    await expect(pending).resolves.toBe(false)
    expect(runtime.state.value.open).toBe(false)
    expect(runtime.items.value).toEqual([])
  })
})

describe('celebrating a medal granted outside practice', () => {
  const buddyMedal = { ...badgeCatalog[0], id: 'firstBuddyRedemption', name: '结伴同行' }

  it('refreshes the catalog and hands the dialog to the next page when the granting page leaves', async () => {
    const { runtime, learning } = setup()
    learning.refreshGrowth.mockResolvedValue({ growth: { badgeCatalog: [...badgeCatalog, buddyMedal] } })
    const purchasePage = Symbol('purchase')
    const homePage = Symbol('home')
    // The purchase page's success sheet is open, so its host may not present yet.
    runtime.setHost(purchasePage, true, false)
    runtime.celebrateGrant('account-a', ['firstBuddyRedemption'])
    await vi.advanceTimersByTimeAsync(0)
    expect(learning.refreshGrowth).toHaveBeenCalledOnce()
    expect(runtime.state.value.open).toBe(false)
    runtime.setHost(purchasePage, false, false)
    runtime.setHost(homePage, true, true)
    expect(runtime.state.value.open).toBe(true)
    expect(runtime.items.value).toEqual([buddyMedal])
    runtime.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    runtime.celebrateGrant('account-a', ['firstBuddyRedemption'])
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.state.value.open).toBe(false)
    expect(learning.refreshGrowth).toHaveBeenCalledOnce()
  })

  it('stays silent for an empty grant or a grant of the previous account', async () => {
    const { runtime, learning, account } = setup()
    runtime.celebrateGrant('account-a', [])
    account.currentAccount.value = { id: 'account-b' }
    runtime.celebrateGrant('account-a', ['firstBuddyRedemption'])
    await vi.advanceTimersByTimeAsync(0)
    expect(learning.refreshGrowth).not.toHaveBeenCalled()
    expect(runtime.state.value).toMatchObject({ accountId: 'account-b', open: false, badges: [] })
  })
})
