import { describe, expect, it, vi } from 'vitest'
import { createFirstRunEntry } from '@/services/first-run-entry'

vi.stubGlobal('uni', { getStorageSync: () => undefined, setStorageSync: () => {}, navigateTo: () => {} })

function harness(options: { navigation?: 'success' | 'fail' | 'pending', storageFails?: boolean } = {}) {
  const storage = new Map<string, unknown>()
  const opened: string[] = []
  let finishNavigation: ((opened: boolean) => void) | undefined
  const checklist = createFirstRunEntry({
    getStorageSync: (key) => {
      if (options.storageFails)
        throw new Error('storage unavailable')
      return storage.get(key)
    },
    setStorageSync: (key, value) => {
      if (options.storageFails)
        throw new Error('storage unavailable')
      storage.set(key, value)
    },
    navigateTo: (url, complete) => {
      opened.push(url)
      if (options.navigation === 'pending')
        finishNavigation = complete
      else
        complete(options.navigation !== 'fail')
    },
  })
  return { checklist, opened, finish: (value: boolean) => finishNavigation?.(value) }
}

describe('first-run entry: onboarding', () => {
  it('opens once for a new account and is not marked seen just by opening', () => {
    const { checklist, opened } = harness()

    expect(checklist.openIfNeeded('a1')).toBe(true)
    expect(checklist.hasSeen('a1')).toBe(false)
    // Still on screen: reported as handled, never opened a second time.
    expect(checklist.openIfNeeded('a1')).toBe(true)
    expect(opened).toEqual(['/pages/onboarding/index'])
  })

  it('stays closed once the learner has handled it', () => {
    const { checklist, opened } = harness()
    checklist.markSeen('a1')

    expect(checklist.openIfNeeded('a1')).toBe(false)
    expect(opened).toEqual([])
  })

  it('keeps accounts apart', () => {
    const { checklist, opened } = harness()
    checklist.openIfNeeded('a1')
    checklist.markSeen('a1')

    expect(checklist.openIfNeeded('a2')).toBe(true)
    expect(opened).toHaveLength(2)
  })

  it('does not open twice while a navigation is still in flight', () => {
    const { checklist, opened, finish } = harness({ navigation: 'pending' })

    expect(checklist.openIfNeeded('a1')).toBe(true)
    expect(checklist.openIfNeeded('a2')).toBe(true)
    finish(true)
    expect(opened).toHaveLength(1)
  })

  it('tries again later when the page could not be opened', () => {
    const { checklist, opened } = harness({ navigation: 'fail' })

    checklist.openIfNeeded('a1')
    checklist.openIfNeeded('a1')

    expect(opened).toHaveLength(2)
  })

  it('never blocks learning when storage fails', () => {
    const { checklist } = harness({ storageFails: true })

    expect(() => checklist.markSeen('a1')).not.toThrow()
    expect(checklist.hasSeen('a1')).toBe(false)
  })
})

describe('first-run entry: wordbooks', () => {
  it('does not open the wordbook choice once onboarding has been handled', () => {
    const { checklist, opened } = harness()
    checklist.markSeen('a1')

    expect(checklist.openIfNeeded('a1')).toBe(false)
    expect(opened).toEqual([])
  })

  it('opens nothing on top of onboarding while it is on screen', () => {
    const { checklist, opened } = harness()

    expect(checklist.openIfNeeded('a1')).toBe(true)
    expect(checklist.openIfNeeded('a1')).toBe(true)
    expect(opened).toEqual(['/pages/onboarding/index'])
  })
})

describe('server-owned goal onboarding status', () => {
  it('requires unfinished answers even with an old local marker, and resumes after exit', () => {
    const { checklist, opened } = harness()
    checklist.markSeen('a1')
    expect(checklist.openIfNeeded('a1', 'required')).toBe(true)
    checklist.leaveIncomplete('a1')
    expect(checklist.openIfNeeded('a1', 'required')).toBe(true)
    expect(opened).toHaveLength(2)
  })

  it('does not force completed or exempt accounts through the questionnaire', () => {
    const { checklist, opened } = harness()
    expect(checklist.openIfNeeded('a1', 'completed')).toBe(false)
    expect(checklist.openIfNeeded('a2', 'exempt')).toBe(false)
    expect(checklist.openIfNeeded('a3', 'completed')).toBe(false)
    expect(opened).toEqual([])
  })
})
