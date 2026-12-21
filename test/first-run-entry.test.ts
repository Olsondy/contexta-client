import { describe, expect, it } from 'vitest'
import { decideAfterOnboarding, decideFirstRunEntry, wordbookPresence } from '@/domain/first-run'

describe('first-run entry', () => {
  it('sends an account that has not handled onboarding there first', () => {
    expect(decideFirstRunEntry({ onboardingSeen: false })).toBe('onboarding')
  })

  it('never sends an account that has handled onboarding anywhere, with or without a wordbook', () => {
    expect(decideFirstRunEntry({ onboardingSeen: true })).toBe('none')
  })
})

describe('after onboarding', () => {
  it('goes on to the first wordbook choice without a wordbook, and back with one', () => {
    expect(decideAfterOnboarding('missing')).toBe('wordbooks')
    expect(decideAfterOnboarding('unknown')).toBe('wordbooks')
    expect(decideAfterOnboarding('present')).toBe('back')
  })

  it('skips the wordbook choice when no wordbook is published', () => {
    expect(decideAfterOnboarding('empty')).toBe('back')
  })
})

describe('wordbook presence', () => {
  it('reads the learning snapshot', () => {
    expect(wordbookPresence({ wordbooksReady: true, wordbooks: [{}], activeWordbookId: 'toefl' })).toBe('present')
    expect(wordbookPresence({ wordbooksReady: true, wordbooks: [{}], activeWordbookId: null })).toBe('missing')
    expect(wordbookPresence({ wordbooksReady: false, wordbooks: [], activeWordbookId: null })).toBe('unknown')
    expect(wordbookPresence({ wordbooksReady: true, wordbooks: [], activeWordbookId: null })).toBe('empty')
  })
})
