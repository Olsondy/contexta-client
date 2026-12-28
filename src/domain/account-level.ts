// Account level display (ADR 0025 / Server ADR 0050). Everything comes from the Server's level
// report and the account's XP total; the client keeps no threshold table and never guesses a level.

interface AccountLevelReport {
  level: number
  levelStartXp: number
  nextLevelXp: number | null
}

export interface AccountLevelDescription {
  level: number
  badge: string
  /** The highest configured level: no progress bar, only the total. */
  maxed: boolean
  /** Progress inside the current level; null at the highest level. */
  progress: { earned: number, span: number, ratio: number, remaining: number } | null
  /** Full sentence for assistive technology. */
  label: string
}

/**
 * Without level settings the Server reports its structural start (Lv 1, from 0 XP, no next level).
 * That is "levels are not configured yet", not a maxed-out Lv 1, so nothing about levels shows.
 */
export function isLevelShown(level: AccountLevelReport | null | undefined): level is AccountLevelReport {
  return Boolean(level) && !(level!.level <= 1 && level!.nextLevelXp === null)
}

export function describeAccountLevel(level: AccountLevelReport, xpTotal: number): AccountLevelDescription {
  const badge = `Lv ${level.level}`
  if (level.nextLevelXp === null || level.nextLevelXp <= level.levelStartXp) {
    return { level: level.level, badge, maxed: true, progress: null, label: `等级 ${level.level}，已达最高等级，累计 ${xpTotal} XP` }
  }
  const span = level.nextLevelXp - level.levelStartXp
  // A total reported outside the level's range is clamped rather than shown as negative or overflowing.
  const earned = Math.min(span, Math.max(0, xpTotal - level.levelStartXp))
  const remaining = span - earned
  return {
    level: level.level,
    badge,
    maxed: false,
    progress: { earned, span, ratio: earned / span, remaining },
    label: `等级 ${level.level}，累计 ${xpTotal} XP，本级进度 ${earned} / ${span}，再得 ${remaining} XP 升到 Lv ${level.level + 1}`,
  }
}

export interface LevelUpDescription {
  from: number
  to: number
  /** Progress inside the old level before the session; null when it was not known. */
  fromRatio: number | null
  /** Progress inside the new level; null when unknown or at the highest level. */
  toRatio: number | null
  /** Sentence under the bar; null when the progress is unknown. */
  detail: string | null
}

interface AccountLevelState {
  level?: AccountLevelReport | null
  xpTotal: number
}

/** The level-up shown with the learning gains: only a change the Server reported for this session. */
export function describeLevelUp(
  levelUp: { from: number, to: number } | null | undefined,
  before: AccountLevelState | null,
  current: AccountLevelState | null,
): LevelUpDescription | null {
  if (!levelUp || levelUp.to <= levelUp.from)
    return null
  // An overview for another level is stale and says nothing about this change.
  const describe = (state: AccountLevelState | null, level: number) => (
    state && isLevelShown(state.level) && state.level.level === level ? describeAccountLevel(state.level, state.xpTotal) : null
  )
  const reached = describe(current, levelUp.to)
  return {
    from: levelUp.from,
    to: levelUp.to,
    fromRatio: describe(before, levelUp.from)?.progress?.ratio ?? null,
    toRatio: reached?.progress?.ratio ?? null,
    detail: reached?.maxed ? '已达最高等级' : reached?.progress ? `再得 ${reached.progress.remaining} XP 即可升级` : null,
  }
}
