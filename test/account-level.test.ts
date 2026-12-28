import { describe, expect, it } from 'vitest'
import { describeAccountLevel, describeLevelUp, isLevelShown } from '@/domain/account-level'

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

describe('level-up in the learning gains', () => {
  const before = { level: { level: 6, levelStartXp: 100, nextLevelXp: 200 }, xpTotal: 180 }
  const current = { level: { level: 7, levelStartXp: 200, nextLevelXp: 400 }, xpTotal: 220 }

  it('shows nothing without a change the Server reported', () => {
    expect(describeLevelUp(null, before, current)).toBeNull()
    expect(describeLevelUp({ from: 7, to: 7 }, before, current)).toBeNull()
  })

  it('goes from the old progress to the new one', () => {
    expect(describeLevelUp({ from: 6, to: 7 }, before, current)).toEqual({ from: 6, to: 7, fromRatio: 0.8, toRatio: 0.1, detail: '再得 180 XP 即可升级' })
  })

  it('leaves progress out when the overview is missing or for another level', () => {
    expect(describeLevelUp({ from: 6, to: 7 }, null, before)).toEqual({ from: 6, to: 7, fromRatio: null, toRatio: null, detail: null })
  })

  it('says so at the highest level', () => {
    const highest = { level: { level: 7, levelStartXp: 200, nextLevelXp: null }, xpTotal: 220 }
    expect(describeLevelUp({ from: 6, to: 7 }, before, highest)).toMatchObject({ toRatio: null, detail: '已达最高等级' })
  })
})
