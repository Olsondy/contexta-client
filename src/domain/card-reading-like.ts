// Client ADR 0037: learners like the card reading on the word card back. The count is the Server's
// and follows the reading text (Server ADR 0097); a like is not a learning fact.

export interface CardReadingLike {
  count: number
  likedByMe: boolean
}

/** The card reading of one word card; the Server resolves the reading from the Release Item. */
export interface CardReadingRef {
  word: string
  releaseItemId?: string
}

export interface SetCardReadingLikeInput extends CardReadingRef {
  liked: boolean
  idempotencyKey: string
}

/** The reading can no longer be liked here: not found, revoked or from an older Release. */
export class CardReadingLikeUnavailableError extends Error {
  constructor() {
    super('这段语境暂时无法点赞')
    this.name = 'CardReadingLikeUnavailableError'
  }
}

/**
 * Compact count for the pill: '' for 0 (icon only), the number below 1000, then K and M. Below
 * 10 units one decimal is kept and floored (1286 → 1.2K); from 10 units on it is an integer.
 */
export function formatLikeCount(count: number): string {
  if (count <= 0)
    return ''
  const unit: [number, string] | null = count >= 1e6 ? [1e6, 'M'] : count >= 1e3 ? [1e3, 'K'] : null
  if (!unit)
    return String(count)
  const value = count / unit[0]
  return `${value < 10 ? Math.floor(value * 10) / 10 : Math.floor(value)}${unit[1]}`
}

/** Screen readers hear the full number, never K or M. */
export function likeAccessibleLabel(like: { count: number | null, likedByMe: boolean }): string {
  const { count, likedByMe } = like
  if (likedByMe)
    return count ? `取消点赞，${count} 人觉得有帮助` : '取消点赞'
  return count ? `给这段语境点赞，${count} 人觉得有帮助` : '给这段语境点赞'
}
