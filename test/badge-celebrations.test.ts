import { afterEach, describe, expect, it, vi } from 'vitest'
import { BADGE_DIALOG_EXIT_MS, createBadgeCelebrations } from '@/domain/badge-celebrations'
import { badgeCatalog } from './helpers/badges'

afterEach(() => vi.useRealTimers())

function setup() {
  vi.useFakeTimers()
  const queue = createBadgeCelebrations()
  queue.setAccount('account-a')
  queue.setPresentationAllowed(true)
  return queue
}

describe('account medal celebration queue', () => {
  it('merges multiple awards from one event, waits for continue and resumes only after dismissal exits', async () => {
    const queue = setup()
    queue.receiveEvent('account-a', { badgesGranted: ['sevenPracticeDays', 'firstWordCompletion', 'sevenPracticeDays'], replayed: false })
    expect(queue.getSnapshot().open).toBe(false)
    let resumed = false
    const continuation = queue.presentPending('account-a', badgeCatalog).then(() => resumed = true)
    expect(queue.getSnapshot()).toMatchObject({ open: true, badges: ['firstWordCompletion', 'sevenPracticeDays'] })
    queue.dismiss()
    expect(queue.getSnapshot().open).toBe(false)
    expect(resumed).toBe(false)
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await continuation
    expect(resumed).toBe(true)
  })

  it('does not celebrate replays, unsupported identifiers, unconfirmed rewards or duplicate notifications', async () => {
    const queue = setup()
    queue.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: true })
    queue.receiveEvent('account-a', { badgesGranted: ['accountWelcome', 'unknown'], replayed: false })
    queue.receiveEvent('account-a', null)
    await queue.presentPending('account-a', badgeCatalog)
    expect(queue.getSnapshot().open).toBe(false)
    queue.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: false })
    const pending = queue.presentPending('account-a', badgeCatalog)
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await pending
    queue.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: false })
    expect(queue.getSnapshot().badges).toEqual([])
  })

  it('defers while another overlay is rendered or the page is in the background, then resumes the same award', async () => {
    const queue = setup()
    queue.setPresentationAllowed(false)
    queue.receiveEvent('account-a', { badgesGranted: ['firstReviewSession'], replayed: false })
    const pending = queue.presentPending('account-a', badgeCatalog)
    expect(queue.getSnapshot().open).toBe(false)
    queue.setPresentationAllowed(true)
    expect(queue.getSnapshot().open).toBe(true)
    queue.setPresentationAllowed(false)
    expect(queue.getSnapshot().open).toBe(false)
    queue.setPresentationAllowed(true)
    expect(queue.getSnapshot().badges).toEqual(['firstReviewSession'])
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await pending
  })

  it('cancels the old continuation and discards late old-account awards on account change', async () => {
    const queue = setup()
    queue.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: false })
    const pending = queue.presentPending('account-a', badgeCatalog)
    queue.setAccount('account-b')
    await expect(pending).resolves.toBe(false)
    queue.receiveEvent('account-a', { badgesGranted: ['sevenPracticeDays'], replayed: false })
    expect(queue.getSnapshot().badges).toEqual([])
    queue.receiveEvent('account-b', { badgesGranted: ['firstWordCompletion'], replayed: false })
    expect(queue.getSnapshot().badges).toEqual(['firstWordCompletion'])
    queue.setAccount(null)
    expect(queue.getSnapshot()).toMatchObject({ accountId: null, open: false, badges: [] })
  })

  it('holds navigation until separate event batches are dismissed and repeated taps cannot dismiss two batches', async () => {
    const queue = setup()
    queue.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: false })
    queue.receiveEvent('account-a', { badgesGranted: ['firstReviewSession'], replayed: false })
    const pending = queue.presentPending('account-a', badgeCatalog)
    const resume = vi.fn()
    void pending.then(resume)
    queue.dismiss()
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    expect(resume).not.toHaveBeenCalled()
    expect(queue.getSnapshot()).toMatchObject({ open: true, badges: ['firstReviewSession'] })
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await pending
    expect(resume).toHaveBeenCalledOnce()
  })

  it('never opens an empty dialog for metadata missing from a batch arriving during another prompt', async () => {
    const queue = setup()
    queue.receiveEvent('account-a', { badgesGranted: ['firstWordCompletion'], replayed: false })
    const pending = queue.presentPending('account-a', badgeCatalog)
    queue.receiveEvent('account-a', { badgesGranted: ['absent'], replayed: false })
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await expect(pending).resolves.toBe(true)
    expect(queue.getSnapshot()).toMatchObject({ open: false, badges: [] })
  })

  it('supports admin-created identifiers once metadata arrives and skips missing metadata', async () => {
    const queue = setup()
    queue.receiveEvent('account-a', { badgesGranted: ['custom-gold', 'absent'], replayed: false })
    const pending = queue.presentPending('account-a', [{ id: 'custom-gold' }])
    expect(queue.getSnapshot()).toMatchObject({ open: true, badges: ['custom-gold'] })
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await expect(pending).resolves.toBe(true)
  })

  it('keeps registration silent even with an expanded catalog', async () => {
    vi.useFakeTimers()
    const queue = createBadgeCelebrations()
    queue.setAccount('registered-account')
    queue.setPresentationAllowed(true)
    queue.receiveEvent('registered-account', { badgesGranted: ['accountWelcome'], replayed: false })
    await queue.presentPending('registered-account', badgeCatalog)
    expect(queue.getSnapshot().open).toBe(false)
    expect(queue.getSnapshot().badges).toEqual([])
    queue.receiveEvent('registered-account', { badgesGranted: ['accountWelcome', 'firstReviewSession'], replayed: false })
    const pending = queue.presentPending('registered-account', badgeCatalog)
    expect(queue.getSnapshot()).toMatchObject({ open: true, badges: ['firstReviewSession'] })
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await pending
  })
})

describe('medals granted by non-learning commands', () => {
  const catalog = [...badgeCatalog, { id: 'firstBuddyRedemption' }, { id: 'yearlyMembershipActivated' }]

  it('celebrates a purchase medal once however often the same order is read', async () => {
    const queue = setup()
    queue.receiveGrant('account-a', ['yearlyMembershipActivated'])
    const pending = queue.presentPending('account-a', catalog)
    expect(queue.getSnapshot()).toMatchObject({ open: true, badges: ['yearlyMembershipActivated'] })
    queue.receiveGrant('account-a', ['yearlyMembershipActivated'])
    queue.dismiss()
    await vi.advanceTimersByTimeAsync(BADGE_DIALOG_EXIT_MS)
    await expect(pending).resolves.toBe(true)
    queue.receiveGrant('account-a', ['yearlyMembershipActivated'])
    expect(queue.getSnapshot()).toMatchObject({ open: false, badges: [] })
  })

  it('ignores empty grants, unknown owners and another account', () => {
    const queue = setup()
    queue.receiveGrant('account-a', [])
    queue.receiveGrant(null, ['firstBuddyRedemption'])
    queue.receiveGrant('account-b', ['firstBuddyRedemption'])
    expect(queue.getSnapshot().badges).toEqual([])
  })

  it('drops a pending grant when the account changes', async () => {
    const queue = setup()
    queue.setPresentationAllowed(false)
    queue.receiveGrant('account-a', ['firstBuddyRedemption'])
    const pending = queue.presentPending('account-a', catalog)
    queue.setAccount('account-b')
    await expect(pending).resolves.toBe(false)
    queue.setPresentationAllowed(true)
    expect(queue.getSnapshot()).toMatchObject({ accountId: 'account-b', open: false, badges: [] })
  })
})
