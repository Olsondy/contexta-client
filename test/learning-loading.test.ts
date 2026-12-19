import { describe, expect, it, vi } from 'vitest'
import { createFixtureLearningRepository, createLearningDataFacade } from '../src/data/learning'

function setup() {
  const repository = createFixtureLearningRepository({ activeWordbookId: 'toefl' })
  const learning = createLearningDataFacade({ repository })
  return { repository, learning }
}

describe('independent learning loading', () => {
  it('loads wordbook selection without reading content, bookmarks or statistics', async () => {
    const { repository, learning } = setup()
    const tracks = vi.spyOn(repository, 'listWordTracks')
    const bookmarks = vi.spyOn(repository, 'listBookmarks')
    const activity = vi.spyOn(repository, 'getActivity')
    await learning.loadWordbooks()
    expect(learning.getSnapshot()).toMatchObject({ wordbooksReady: true, ready: false, bookmarksReady: false })
    expect(tracks).not.toHaveBeenCalled()
    expect(bookmarks).not.toHaveBeenCalled()
    expect(activity).not.toHaveBeenCalled()
  })

  it('does not let failed bookmarks or statistics block the learning page', async () => {
    const { repository, learning } = setup()
    const bookmarks = vi.spyOn(repository, 'listBookmarks').mockRejectedValue(new Error('Unavailable'))
    const activity = vi.spyOn(repository, 'getActivity').mockRejectedValue(new Error('Unavailable'))
    await learning.loadLearning()
    expect(learning.getSnapshot()).toMatchObject({ ready: true, progressReady: true })
    expect(learning.getSnapshot().wordTracks.length).toBeGreaterThan(0)
    expect(bookmarks).toHaveBeenCalledOnce()
    expect(learning.getSnapshot().bookmarksReady).toBe(false)
    expect(activity).not.toHaveBeenCalled()
  })

  it('loads saved state on direct entry to either learning page without loading other wordbooks', async () => {
    const { repository, learning } = setup()
    const tracks = vi.spyOn(repository, 'listWordTracks')
    const bookmarks = vi.spyOn(repository, 'listBookmarks')
    await learning.loadLearning('toefl')
    expect(learning.getSnapshot()).toMatchObject({ bookmarksReady: true, bookmarks: expect.arrayContaining([expect.objectContaining({ word: 'prized' })]) })
    expect(tracks).toHaveBeenCalledExactlyOnceWith('toefl')
    expect(bookmarks).toHaveBeenCalledOnce()
    await learning.startSession({ wordbookId: 'toefl', word: 'prized' })
    expect(learning.getSnapshot().bookmarks.some(item => item.word === 'prized')).toBe(true)
  })

  it('refreshes saved state when returning to learning and preserves it on read failure', async () => {
    const { repository, learning } = setup()
    await learning.loadLearning()
    await repository.setBookmark({ wordbookId: 'toefl', word: 'prized', bookmarked: false, changedAt: new Date().toISOString() })
    await learning.loadLearning()
    expect(learning.getSnapshot().bookmarks.some(item => item.word === 'prized')).toBe(false)
    const previous = learning.getSnapshot().bookmarks
    vi.spyOn(repository, 'listBookmarks').mockRejectedValue(new Error('Unavailable'))
    await learning.loadLearning()
    expect(learning.getSnapshot()).toMatchObject({ ready: true, bookmarksReady: true, bookmarks: previous })
  })

  it('publishes bookmark facts even when saved-page content cannot load', async () => {
    const { repository, learning } = setup()
    vi.spyOn(repository, 'listWordTracks').mockRejectedValue(new Error('Unavailable'))
    await expect(learning.loadBookmarks()).rejects.toThrow('Unavailable')
    expect(learning.getSnapshot()).toMatchObject({ bookmarksReady: true, bookmarks: expect.arrayContaining([expect.objectContaining({ word: 'prized' })]) })
  })

  it('does not overwrite a confirmed toggle with a delayed bookmark read', async () => {
    const { repository, learning } = setup()
    const oldBookmarks = await repository.listBookmarks()
    let resolve!: (value: typeof oldBookmarks) => void
    vi.spyOn(repository, 'listBookmarks').mockImplementationOnce(() => new Promise((done) => {
      resolve = done
    }))
    const loading = learning.loadLearning()
    await vi.waitFor(() => expect(resolve).toBeDefined())
    await learning.toggleBookmark({ wordbookId: 'toefl', word: 'prized' })
    resolve(oldBookmarks)
    await loading
    expect(learning.getSnapshot().bookmarks.some(item => item.word === 'prized')).toBe(false)
  })

  it('rejects delayed bookmarks from the previous account', async () => {
    const { repository, learning } = setup()
    const oldBookmarks = await repository.listBookmarks()
    let resolve!: (value: typeof oldBookmarks) => void
    vi.spyOn(repository, 'listBookmarks').mockImplementationOnce(() => new Promise((done) => {
      resolve = done
    }))
    const loading = learning.loadLearning()
    await vi.waitFor(() => expect(resolve).toBeDefined())
    learning.clear()
    resolve(oldBookmarks)
    await expect(loading).rejects.toThrow('账户已切换')
    expect(learning.getSnapshot()).toMatchObject({ bookmarksReady: false, bookmarks: [] })
  })

  it('retains successful content and statistics when a refresh fails', async () => {
    const { repository, learning } = setup()
    await learning.loadLearning()
    await learning.getOverallActivity()
    const previous = learning.getSnapshot()
    vi.spyOn(repository, 'listWordbooks').mockRejectedValue(new Error('Unavailable'))
    await expect(learning.loadLearning()).rejects.toThrow('Unavailable')
    expect(learning.getSnapshot()).toEqual(previous)
    vi.spyOn(repository, 'getActivity').mockRejectedValue(new Error('Unavailable'))
    await expect(learning.getOverallActivity()).rejects.toThrow('Unavailable')
    expect(learning.getSnapshot().overallActivity).toEqual(previous.overallActivity)
  })

  it('shares overlapping page loads rather than duplicating the wordbook request', async () => {
    const { repository, learning } = setup()
    const books = vi.spyOn(repository, 'listWordbooks')
    await Promise.all([learning.loadLearning(), learning.loadProgress(), learning.loadWordbooks()])
    expect(books).toHaveBeenCalledOnce()
  })

  it('removes cached renderable content when its release is revoked', async () => {
    const { repository, learning } = setup()
    await learning.loadLearning()
    vi.spyOn(repository, 'listWordTracks').mockRejectedValue({ code: 'RELEASE_REVOKED' })
    await expect(learning.loadLearning()).rejects.toMatchObject({ code: 'RELEASE_REVOKED' })
    expect(learning.getSnapshot()).toMatchObject({ ready: false, wordTracks: [], session: null })
  })

  it('commits a confirmed wordbook change without requiring follow-up reads to succeed', async () => {
    const { repository, learning } = setup()
    await learning.loadWordbooks()
    vi.spyOn(repository, 'listWordTracks').mockRejectedValue(new Error('Unavailable'))
    await learning.setActiveWordbook('ielts')
    expect(learning.getSnapshot()).toMatchObject({ activeWordbookId: 'ielts', ready: false, progressReady: false })
    vi.spyOn(repository, 'setActiveWordbook').mockRejectedValue(new Error('Unavailable'))
    await expect(learning.setActiveWordbook('toefl')).rejects.toThrow('Unavailable')
    expect(learning.getSnapshot().activeWordbookId).toBe('ielts')
  })

  it('clears cached pages and rejects in-flight results after an account switch', async () => {
    const { repository, learning } = setup()
    let resolve!: (value: Awaited<ReturnType<typeof repository.listWordbooks>>) => void
    const books = await repository.listWordbooks()
    vi.spyOn(repository, 'listWordbooks').mockImplementation(() => new Promise((done) => {
      resolve = done
    }))
    const listener = vi.fn()
    const unsubscribe = learning.subscribe(listener)
    const loading = learning.loadWordbooks()
    learning.clear()
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ wordbooksReady: false, wordbooks: [] }))
    resolve(books)
    await expect(loading).rejects.toThrow('账户已切换')
    expect(learning.getSnapshot().wordbooks).toEqual([])
    unsubscribe()
  })

  it('loads a saved word from another wordbook without substituting an unrelated word', async () => {
    const { learning } = setup()
    await learning.loadLearning('ielts')
    expect(learning.getSnapshot().activeWordbookId).toBe('toefl')
    expect(learning.getWordTrack({ wordbookId: 'ielts' })?.wordbookId).toBe('ielts')
    expect(learning.getWordTrack({ wordbookId: 'toefl', word: 'unavailable' })).toBeNull()
  })
})
