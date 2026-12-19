import type { WordFrequencyLevel } from '@/domain/learning-content'

/**
 * Home status-row copy for the Release-frozen learning priority (Client ADR 0036). The wording
 * says how to study the word and never mentions frequency, exams or official sources.
 */
export interface LearningPriorityMeta {
  label: string
  description: string
  activeSegments: 1 | 2 | 3
}

export const learningPriorityLevels = ['high', 'medium', 'low'] as const satisfies readonly WordFrequencyLevel[]

export const learningPriorityMeta: Record<WordFrequencyLevel, LearningPriorityMeta> = {
  high: { label: '优先掌握', description: '建议先学', activeSegments: 3 },
  medium: { label: '持续巩固', description: '按常规节奏学', activeSegments: 2 },
  low: { label: '按需学习', description: '有余力再学', activeSegments: 1 },
}

export const learningPrioritySheetTitle = '学习建议'
export const learningPrioritySheetSubtitle = '按这本词本的用途和主题给出，只供参考。'
