import { describe, expect, it } from 'vitest'
import { getFixtureWordTrack, getTrackLearningPriority, isLearningWordComplete } from '../src/domain/learning-content'

describe('fixture frozen word tracks', () => {
  it('resolves a selected word and falls back deterministically', () => {
    expect(getFixtureWordTrack('construction').word).toBe('construction')
    expect(getFixtureWordTrack('unknown').word).toBe('prized')
    expect(getFixtureWordTrack(undefined).word).toBe('prized')
  })

  it('marks a word complete only after its base question set is finished', () => {
    expect(isLearningWordComplete(getFixtureWordTrack('construction'))).toBe(true)
    expect(isLearningWordComplete(getFixtureWordTrack('prized'))).toBe(false)
  })

  it('keeps card-back learning content within the fixed editorial limits', () => {
    for (const track of ['prized', 'congratulation', 'construction'].map(getFixtureWordTrack)) {
      expect(track.releaseId).toBe('fixture-editorial-v3')
      expect(track.phonetics.us).toMatch(/^\[.+\]$/)
      expect(track.phonetics.uk).toMatch(/^\[.+\]$/)
      expect(track.senses.length).toBeGreaterThanOrEqual(1)
      expect(track.senses.length).toBeLessThanOrEqual(2)
      expect(track.relatedVocabulary.length).toBeGreaterThan(0)
      const question = track.question!
      expect(question.source).toBe('非官方内容')
      expect(question.promptTranslation).toBeTruthy()
      expect(question.choices.every(choice => (
        choice.translation.length > 0 && choice.analysis.length > 0
      ))).toBe(true)
      expect(question.contextAnalysis).toBeTruthy()
      expect(question.choices.find(choice => (
        choice.id === question.closestDistractorChoiceId
      ))?.correct).toBe(false)
      expect(Object.values(question.distractorComparison).every(Boolean)).toBe(true)
      expect(
        `${question.passageBefore}${question.highlightedText}${question.passageAfter}`,
      ).not.toMatch(/TPO|Louis Comfort Tiffany|canal changed the movement of goods/i)
    }
  })

  it('stores independent frequency levels for IELTS and TOEFL', () => {
    const prized = getFixtureWordTrack('prized')
    const congratulation = getFixtureWordTrack('congratulation')

    expect(getTrackLearningPriority(prized, 'TOEFL')).toBe('high')
    expect(getTrackLearningPriority(prized, 'IELTS')).toBe('medium')
    expect(getTrackLearningPriority(congratulation, 'TOEFL')).toBe('low')
    expect(getTrackLearningPriority(congratulation, 'IELTS')).toBe('high')
  })
})
