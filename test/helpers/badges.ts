import type { BadgeDefinition } from '@/domain/growth-badges'

export const badgeCatalog: BadgeDefinition[] = [
  ['firstWordCompletion', '点亮第一词'],
  ['firstReviewSession', '温故知新'],
  ['sevenPracticeDays', '七日同行'],
  ['firstDailyGoal', '今日有成'],
  ['firstCorrectedMistake', '拨云见晴'],
  ['accountWelcome', '初次相遇'],
  ['firstWordbookCompletion', '一册功成'],
].map(([id, name]) => ({
  id,
  name,
  description: `${name}的说明`,
  material: id === 'firstWordbookCompletion' ? 'gold' : 'silver',
  version: '0123456789abcdef',
  colorUrl: `https://assets.example/${id}/color.png`,
  grayscaleUrl: `https://assets.example/${id}/grayscale.png`,
}))
