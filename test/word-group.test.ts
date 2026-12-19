import { describe, expect, it } from 'vitest'
import {
  fitTitleLines,
  groupOfIndex,
  groupRange,
  randomOtherGroupIndex,
  restoreWordIndex,
  stepGroupIndex,
  stepWordIndex,
  wordGroupCount,
} from '../src/domain/word-group'

describe('word groups', () => {
  it('cuts the list into fours and keeps a short last group', () => {
    expect(wordGroupCount(10)).toBe(3)
    expect(groupRange(2, 10)).toEqual([8, 10])
    expect(groupOfIndex(7)).toBe(1)
    expect(wordGroupCount(0)).toBe(0)
  })

  it('loops words across group boundaries and both ends', () => {
    expect(stepWordIndex(3, 1, 10)).toBe(4)
    expect(stepWordIndex(9, 1, 10)).toBe(0)
    expect(stepWordIndex(0, -1, 10)).toBe(9)
  })

  it('loops groups and lands on their first word', () => {
    expect(stepGroupIndex(5, 1, 10)).toBe(8)
    expect(stepGroupIndex(9, 1, 10)).toBe(0)
    expect(stepGroupIndex(1, -1, 10)).toBe(8)
  })

  it('cannot move inside a single word or a single group', () => {
    expect(stepWordIndex(0, 1, 1)).toBe(0)
    expect(stepGroupIndex(2, 1, 3)).toBe(0)
    expect(randomOtherGroupIndex(2, 3, () => 0.7)).toBe(0)
  })

  it('never draws the current group', () => {
    for (const draw of [0, 0.2, 0.5, 0.99]) {
      const index = randomOtherGroupIndex(4, 12, () => draw)
      expect(groupOfIndex(index)).not.toBe(1)
      expect(index % 4).toBe(0)
    }
  })
})

describe('remembered position', () => {
  const tracks = [
    { word: 'a', releaseItemId: 'r-a', wordId: 'w-a' },
    { word: 'b', releaseItemId: 'r-b2', wordId: 'w-b' },
    { word: 'c', releaseItemId: 'r-c', wordId: 'w-c' },
  ]

  it('finds the word by release item, then by word id after a content update', () => {
    expect(restoreWordIndex(tracks, { word: 'c', releaseItemId: 'r-c' })).toBe(2)
    expect(restoreWordIndex(tracks, { word: 'b', releaseItemId: 'r-b1', wordId: 'w-b' })).toBe(1)
  })

  it('starts at the beginning for an unknown or missing word', () => {
    expect(restoreWordIndex(tracks, { word: 'z', releaseItemId: 'r-z', wordId: 'w-z' })).toBe(0)
    expect(restoreWordIndex(tracks, null)).toBe(0)
    expect(restoreWordIndex(tracks, { word: 'a' })).toBe(0)
  })
})

describe('english title fit', () => {
  // Word widths are given as if measured at 100px.
  const base = { spaceWidth: 25, measuredAt: 100, columnWidth: 358 }

  it('stacks words of similar width to fill a tall space', () => {
    const fit = fitTitleLines({ ...base, words: ['Academic', 'Reading', 'Vocabulary'], wordWidths: [440, 390, 520], availableHeight: 180 })
    expect(fit.lines).toEqual(['Academic', 'Reading', 'Vocabulary'])
    expect(fit.fontSize).toBeLessThanOrEqual(48)
  })

  it('keeps more words per line when the height is tight, descenders included', () => {
    const fit = fitTitleLines({ ...base, words: ['Academic', 'Reading', 'Vocabulary'], wordWidths: [440, 390, 520], availableHeight: 90 })
    expect(fit.lines).toHaveLength(2)
    // Two lines at line-height 1 plus the descender room still fit the height.
    expect(fit.fontSize * (2 + 0.22)).toBeLessThanOrEqual(90 + 0.1)
  })

  it('caps a short name below the word on the cards and floors a very long one', () => {
    expect(fitTitleLines({ ...base, words: ['Core'], wordWidths: [200], availableHeight: 300 }).fontSize).toBe(48)
    const long = fitTitleLines({ ...base, words: ['Interdisciplinarity'], wordWidths: [1900], availableHeight: 300 })
    expect(long.fontSize).toBe(28)
    expect(long.lines).toEqual(['Interdisciplinarity'])
  })

  it('breaks after a colon and drops it, since the line break already separates the parts', () => {
    const fit = fitTitleLines({
      ...base,
      words: ['TOEFL', 'Vocabulary:', 'Data', 'and', 'Trends'],
      wordWidths: [290, 540, 230, 170, 300],
      availableHeight: 150,
    })
    expect(fit.lines).toEqual(['TOEFL Vocabulary', 'Data and Trends'])
  })

  it('treats a lone middle dot or dash the same way and never shows it', () => {
    const fit = fitTitleLines({
      ...base,
      words: ['IELTS', 'Vocabulary', '·', 'Study', 'Abroad', 'Life'],
      wordWidths: [270, 520, 40, 260, 330, 170],
      availableHeight: 150,
    })
    expect(fit.lines).toEqual(['IELTS Vocabulary', 'Study Abroad Life'])
  })
})
