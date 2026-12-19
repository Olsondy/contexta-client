import { describe, expect, it } from 'vitest'
import { decideAfterOnboarding, decideFirstRunEntry, wordbookPresence } from '@/domain/first-run'

describe('first-run entry', () => {
  it('sends a new account to onboarding before anything else', () => {
    expect(decideFirstRunEntry({ onboardingSeen: false, wordbook: 'missing' })).toBe('onboarding')
    expect(decideFirstRunEntry({ onboardingSeen: false, wordbook: 'unknown' })).toBe('onboarding')
  })

  it('sends an account that has seen onboarding but has no wordbook to the first wordbook choice', () => {
    expect(decideFirstRunEntry({ onboardingSeen: true, wordbook: 'missing' })).toBe('wordbooks')
  })

  it('leaves an account that already learns where it is', () => {
    expect(decideFirstRunEntry({ onboardingSeen: true, wordbook: 'present' })).toBe('none')
  })

  it('still shows onboarding once to an account that already has a wordbook', () => {
    expect(decideFirstRunEntry({ onboardingSeen: false, wordbook: 'present' })).toBe('onboarding')
  })

  it('waits for the wordbook list before choosing the wordbook page', () => {
    expect(decideFirstRunEntry({ onboardingSeen: true, wordbook: 'unknown' })).toBe('none')
  })

  it('sends nowhere when no wordbook is published', () => {
    expect(decideFirstRunEntry({ onboardingSeen: true, wordbook: 'empty' })).toBe('none')
    expect(decideFirstRunEntry({ onboardingSeen: false, wordbook: 'empty' })).toBe('onboarding')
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
