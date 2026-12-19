export type WordbookId = string

export interface WordbookDefinition {
  id: WordbookId
  exam: 'IELTS' | 'TOEFL'
  title: string
  englishTitle: string
  description: string
  coverUrl: string
  thumbnailUrl: string
  hasLearningRecord: boolean
  completedWordCount: number
  vocabularyTotal: number
}

export const wordbookDefinitions: WordbookDefinition[] = [
  {
    id: 'ielts',
    exam: 'IELTS',
    title: '雅思词汇',
    englishTitle: 'IELTS Vocabulary',
    description: '多场景词汇练习，训练词义理解与推断',
    coverUrl: '/static/wordbooks/ielts.jpg',
    thumbnailUrl: '/static/wordbooks/ielts.jpg',
    hasLearningRecord: false,
    completedWordCount: 0,
    vocabularyTotal: 2000,
  },
  {
    id: 'toefl',
    exam: 'TOEFL',
    title: '托福词汇',
    englishTitle: 'TOEFL Vocabulary',
    description: '综合词汇练习，覆盖学术、校园、科技等八类场景，训练词义理解与推断',
    coverUrl: '/static/wordbooks/toefl.jpg',
    thumbnailUrl: '/static/wordbooks/toefl.jpg',
    hasLearningRecord: true,
    completedWordCount: 7,
    vocabularyTotal: 2000,
  },
]

export function isWordbookId(value: unknown): value is WordbookId {
  return typeof value === 'string' && value.trim().length > 0
}

export function needsWordbookSelection(state: {
  wordbooksReady: boolean
  wordbooks: readonly unknown[]
  activeWordbookId: WordbookId | null
}): boolean {
  return state.wordbooksReady
    && state.wordbooks.length > 0
    && state.activeWordbookId === null
}

export function getWordbookDefinition(value: unknown): WordbookDefinition {
  return wordbookDefinitions.find(wordbook => wordbook.id === value) ?? wordbookDefinitions[0]
}

export function getWordbookDefinitionIndex(value: unknown): number {
  const index = wordbookDefinitions.findIndex(wordbook => wordbook.id === value)
  return index >= 0 ? index : 0
}

export function getWordbookActionLabel(
  wordbook: WordbookDefinition,
  activeWordbookId: WordbookId | null,
): string {
  if (!activeWordbookId)
    return `选择${wordbook.title} · 开始学习`

  const learningAction = wordbook.hasLearningRecord ? '继续学习' : '开始学习'
  if (activeWordbookId !== wordbook.id)
    return `切换到${wordbook.title} · ${learningAction}`

  return learningAction
}

export function getActiveWordbookStatusLabel(activeWordbookId: WordbookId | null): string {
  if (!activeWordbookId)
    return '选择你的词本'

  return `正在学习 · ${getWordbookDefinition(activeWordbookId).title}`
}
