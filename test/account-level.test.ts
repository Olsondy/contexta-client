import { describe, expect, it } from 'vitest'
import { describeAccountLevel, isLevelShown } from '@/domain/account-level'

describe('account level', () => {
  it('shows progress inside the current level and what is left to the next', () => {
    expect(describeAccountLevel({ level: 12, levelStartXp: 930, nextLevelXp: 1260 }, 1000)).toEqual({
      level: 12,
      badge: 'Lv 12',
      maxed: false,
      progress: { earned: 70, span: 330, ratio: 70 / 330, remaining: 260 },
      label: '等级 12，累计 1000 XP，本级进度 70 / 330，再得 260 XP 升到 Lv 13',
    })
  })

  it('shows only the total at the highest configured level', () => {
    expect(describeAccountLevel({ level: 30, levelStartXp: 20640, nextLevelXp: null }, 21000)).toMatchObject({
      badge: 'Lv 30',
      maxed: true,
      progress: null,
    })
  })

  it('shows nothing about levels while the Server has no level settings', () => {
    expect(isLevelShown({ level: 1, levelStartXp: 0, nextLevelXp: null })).toBe(false)
    expect(isLevelShown(null)).toBe(false)
    expect(isLevelShown(undefined)).toBe(false)
  })

  it('shows configured levels, including Lv 1 on its way to Lv 2 and the highest level', () => {
    expect(isLevelShown({ level: 1, levelStartXp: 0, nextLevelXp: 20 })).toBe(true)
    expect(isLevelShown({ level: 30, levelStartXp: 20640, nextLevelXp: null })).toBe(true)
  })

  it('clamps a total reported outside the level range', () => {
    expect(describeAccountLevel({ level: 2, levelStartXp: 20, nextLevelXp: 50 }, 10).progress).toMatchObject({ earned: 0, remaining: 30 })
    expect(describeAccountLevel({ level: 2, levelStartXp: 20, nextLevelXp: 50 }, 80).progress).toMatchObject({ earned: 30, ratio: 1, remaining: 0 })
  })
})
