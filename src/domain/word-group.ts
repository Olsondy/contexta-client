/**
 * Word groups on the learning home (Client ADR 0042). Grouping only changes how words are shown: the
 * wordbook's word list keeps its order and every word is still learnt on its own.
 */

export const WORD_GROUP_SIZE = 4

export interface WordIdentity {
  word: string
  releaseItemId?: string | null
  wordId?: string | null
}

export function wordGroupCount(total: number, size = WORD_GROUP_SIZE): number {
  return total > 0 ? Math.ceil(total / size) : 0
}

export function groupOfIndex(index: number, size = WORD_GROUP_SIZE): number {
  return Math.max(0, Math.floor(index / size))
}

/** Index range `[start, end)` of a group; the last group may hold fewer words. */
export function groupRange(group: number, total: number, size = WORD_GROUP_SIZE): [number, number] {
  const start = Math.min(group * size, total)
  return [start, Math.min(start + size, total)]
}

/** The next or previous word; past either end it loops round. */
export function stepWordIndex(index: number, direction: 1 | -1, total: number): number {
  if (total <= 0)
    return 0
  return (index + direction + total) % total
}

/** The first word of the next or previous group; groups loop round. */
export function stepGroupIndex(index: number, direction: 1 | -1, total: number, size = WORD_GROUP_SIZE): number {
  const count = wordGroupCount(total, size)
  if (count <= 1)
    return groupRange(0, total, size)[0]
  const group = (groupOfIndex(index, size) + direction + count) % count
  return groupRange(group, total, size)[0]
}

/** The first word of a random group other than the current one. `random` returns [0, 1). */
export function randomOtherGroupIndex(index: number, total: number, random: () => number, size = WORD_GROUP_SIZE): number {
  const count = wordGroupCount(total, size)
  const current = groupOfIndex(index, size)
  if (count <= 1)
    return groupRange(0, total, size)[0]
  // Draw among the other groups only, so a single call always moves.
  const draw = Math.min(count - 2, Math.floor(random() * (count - 1)))
  const group = draw >= current ? draw + 1 : draw
  return groupRange(group, total, size)[0]
}

/**
 * Where a remembered word sits now. Matched by content identity (release item, then word id), never by
 * position, since the list can change between visits. An unknown or retired word starts at the beginning.
 */
export function restoreWordIndex(tracks: readonly WordIdentity[], remembered: WordIdentity | null | undefined): number {
  if (!remembered)
    return 0
  const byRelease = remembered.releaseItemId
    ? tracks.findIndex(track => track.releaseItemId === remembered.releaseItemId)
    : -1
  if (byRelease >= 0)
    return byRelease
  const byWordId = remembered.wordId
    ? tracks.findIndex(track => track.wordId === remembered.wordId)
    : -1
  return Math.max(0, byWordId)
}

export function wordIdentity(track: WordIdentity): WordIdentity {
  return {
    word: track.word,
    ...(track.releaseItemId ? { releaseItemId: track.releaseItemId } : {}),
    ...(track.wordId ? { wordId: track.wordId } : {}),
  }
}

export interface TitleFitInput {
  words: readonly string[]
  /** Width of each word and of one space, measured at `measuredAt` px. */
  wordWidths: readonly number[]
  spaceWidth: number
  measuredAt: number
  columnWidth: number
  availableHeight: number
  lineHeight?: number
  /** Room kept under the last line for descenders (y, g, p), as a share of the font size. */
  descender?: number
  fill?: number
  minSize?: number
  maxSize?: number
}

export interface TitleFit {
  lines: string[]
  fontSize: number
}

function splits(count: number, parts: number): number[][] {
  if (parts === 1)
    return [[count]]
  const result: number[][] = []
  for (let first = 1; first <= count - parts + 1; first++) {
    for (const rest of splits(count - first, parts - 1))
      result.push([first, ...rest])
  }
  return result
}

const SEPARATOR_TOKEN = /^[·•|\-–—]$/u
const TRAILING_COLON = /[:：]$/u

/**
 * Where a name splits into a heading and the rest: after a word ending in a colon ("IELTS Vocabulary:
 * Study Abroad Life"), or at a lone separator ("IELTS Vocabulary · Study Abroad Life"). The large title
 * always breaks there and drops the mark, since the line break already separates the two parts.
 */
function titleParts(words: readonly string[], widths: readonly number[]) {
  const separator = words.findIndex((word, index) => index > 0 && index < words.length - 1 && SEPARATOR_TOKEN.test(word))
  if (separator >= 0) {
    return {
      words: words.filter((_, index) => index !== separator),
      widths: widths.filter((_, index) => index !== separator),
      breakAfter: separator,
    }
  }
  const colon = words.findIndex((word, index) => index < words.length - 1 && TRAILING_COLON.test(word))
  if (colon >= 0) {
    return {
      words: words.map((word, index) => (index === colon ? word.replace(TRAILING_COLON, '') : word)),
      widths,
      breakAfter: colon + 1,
    }
  }
  return { words: [...words], widths, breakAfter: 0 }
}

/**
 * Magazine-style English title: try every way to break the words into lines (order kept), give all lines
 * one size so the widest fills `fill` of the column, and keep the break with the largest size that also
 * fits the height, descenders included. Ties keep fewer lines. A heading before a colon or separator
 * always ends its line, and stays on one line whenever it fits. Measurement happens outside; this only decides.
 */
export function fitTitleLines(input: TitleFitInput): TitleFit {
  const {
    spaceWidth,
    measuredAt,
    columnWidth,
    availableHeight,
    lineHeight = 1,
    descender = 0.22,
    fill = 0.94,
    minSize = 28,
    maxSize = 48,
  } = input
  const { words, widths, breakAfter } = titleParts(input.words, input.wordWidths)
  if (words.length === 0)
    return { lines: [], fontSize: minSize }
  // The heading stays on one line unless it cannot fit the column even at the smallest size.
  const headingWidth = widths.slice(0, breakAfter).reduce((sum, value) => sum + value, 0) + spaceWidth * Math.max(0, breakAfter - 1)
  const headingWhole = breakAfter > 0 && headingWidth * minSize / measuredAt <= columnWidth * fill

  let best: { lines: string[], size: number } | null = null
  for (let parts = breakAfter ? 2 : 1; parts <= words.length; parts++) {
    for (const sizes of splits(words.length, parts)) {
      let cursor = 0
      const lines: string[] = []
      let widest = 0
      let breaksAtHeading = !breakAfter
      for (const length of sizes) {
        const slice = words.slice(cursor, cursor + length)
        const width = widths.slice(cursor, cursor + length).reduce((sum, value) => sum + value, 0)
          + spaceWidth * (length - 1)
        widest = Math.max(widest, width)
        lines.push(slice.join(' '))
        cursor += length
        if (cursor === breakAfter)
          breaksAtHeading = true
      }
      if (!breaksAtHeading || (headingWhole && sizes[0] !== breakAfter))
        continue
      const byWidth = widest > 0 ? measuredAt * columnWidth * fill / widest : maxSize
      const byHeight = availableHeight > 0 ? availableHeight / (parts * lineHeight + descender) : maxSize
      const size = Math.min(byWidth, byHeight, maxSize)
      if (!best || size > best.size + 0.5)
        best = { lines, size }
    }
  }
  return { lines: best!.lines, fontSize: Math.max(minSize, Math.round(best!.size * 10) / 10) }
}
