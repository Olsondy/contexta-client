import { describe, expect, it } from 'vitest'
import {
  getActiveWordbookStatusLabel,
  getWordbookActionLabel,
  getWordbookDefinition,
  getWordbookDefinitionIndex,
  isWordbookId,
  needsWordbookSelection,
  wordbookDefinitions,
} from '../src/domain/wordbooks'

describe('wordbook definitions', () => {
  it('contains only the two confirmed MVP wordbooks', () => {
    expect(wordbookDefinitions.map(wordbook => wordbook.id)).toEqual(['ielts', 'toefl'])
  })

  it('validates and resolves a stored active wordbook deterministically', () => {
    expect(isWordbookId('ielts')).toBe(true)
    expect(isWordbookId('cet-6')).toBe(true)
    expect(isWordbookId('')).toBe(false)
    expect(getWordbookDefinition('toefl').title).toBe('托福词汇')
    expect(getWordbookDefinition('unknown').id).toBe('ielts')
    expect(getWordbookDefinitionIndex('toefl')).toBe(1)
    expect(getWordbookDefinitionIndex(undefined)).toBe(0)
  })

  it('keeps current, preview, and per-wordbook learning records independent', () => {
    const ielts = getWordbookDefinition('ielts')
    const toefl = getWordbookDefinition('toefl')

    expect(getWordbookActionLabel(ielts, null)).toBe('选择雅思词汇 · 开始学习')
    expect(getWordbookActionLabel(toefl, 'ielts')).toBe('切换到托福词汇 · 继续学习')
    expect(getWordbookActionLabel(ielts, 'toefl')).toBe('切换到雅思词汇 · 开始学习')
    expect(getWordbookActionLabel(toefl, 'toefl')).toBe('继续学习')
    expect(getWordbookActionLabel(ielts, 'ielts')).toBe('开始学习')
  })

  it('keeps the current wordbook status fixed independently of the preview', () => {
    expect(getActiveWordbookStatusLabel(null)).toBe('选择你的词本')
    expect(getActiveWordbookStatusLabel('ielts')).toBe('正在学习 · 雅思词汇')
    expect(getActiveWordbookStatusLabel('toefl')).toBe('正在学习 · 托福词汇')
  })

  it('opens initial selection only when selectable wordbooks actually exist', () => {
    expect(needsWordbookSelection({ wordbooksReady: false, wordbooks: [], activeWordbookId: null })).toBe(false)
    expect(needsWordbookSelection({ wordbooksReady: true, wordbooks: [], activeWordbookId: null })).toBe(false)
    expect(needsWordbookSelection({ wordbooksReady: true, wordbooks: [{}], activeWordbookId: null })).toBe(true)
    expect(needsWordbookSelection({ wordbooksReady: true, wordbooks: [{}], activeWordbookId: 'ielts' })).toBe(false)
  })
})
