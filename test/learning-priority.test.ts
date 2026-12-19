import { describe, expect, it } from 'vitest'
import { learningPriorityLevels, learningPriorityMeta, learningPrioritySheetSubtitle, learningPrioritySheetTitle } from '@/domain/learning-priority'

describe('learning priority copy (Client ADR 0036)', () => {
  it('maps each level to action wording and a 1–3 segment meter', () => {
    expect(learningPriorityLevels.map(level => [learningPriorityMeta[level].label, learningPriorityMeta[level].activeSegments]))
      .toEqual([['优先掌握', 3], ['持续巩固', 2], ['按需学习', 1]])
  })

  it('never claims frequency, exams or official sources', () => {
    const copy = [
      learningPrioritySheetTitle,
      learningPrioritySheetSubtitle,
      ...Object.values(learningPriorityMeta).flatMap(meta => [meta.label, meta.description]),
    ].join('')
    for (const word of ['词频', '考频', '官方', '优先级'])
      expect(copy).not.toContain(word)
  })
})
