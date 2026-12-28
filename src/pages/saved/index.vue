<script setup lang="ts">
import type { LearningDataSnapshot } from '@/data/learning'
import type { WordbookId } from '@/domain/wordbooks'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { usePageBlurTransition } from '@/composables/usePageBlurTransition'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useLearningData } from '@/data/learning'
import { isLockedWord } from '@/domain/wordbook-access'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { openWordbookUnlock } from '@/services/wordbook-unlock'
import { useAccountStore } from '@/stores/account'

definePage({ layout: false })

/** A saved word in one wordbook; `locked` when an ended entitlement put it back behind the trial. */
interface SavedWordEntry {
  wordbookId: WordbookId
  word: string
  senses: Array<{ partOfSpeech: string, meaning: string }>
  meaning: string
  locked: boolean
}

interface SavedTrackItem {
  wordbookId: WordbookId
  word: string
  createdAt: string
  track: SavedWordEntry
  tracks: SavedWordEntry[]
}

interface SavedTrackGroup {
  dayKey: string
  heading: string
  items: SavedTrackItem[]
}

interface WordbookTag {
  wordbookId: WordbookId
  title: string
}

const learning = useLearningData()
const account = useAccountStore()
const pageCanvasStyle = usePageCanvas()
const loginRequired = computed(() => !account.isAuthenticated.value)
const openLogin = useLoginEntry()
const learningSnapshot = useLearningSnapshot(learning)

function getItemWordbookTags(item: SavedTrackItem): WordbookTag[] {
  return item.tracks
    .map((track) => {
      const wordbook = learningSnapshot.value.wordbooks.find(item => item.id === track.wordbookId)
      return {
        wordbookId: track.wordbookId,
        title: wordbook?.title ?? '词本',
      }
    })
}

function getPrimaryWordbookTag(item: SavedTrackItem): WordbookTag | null {
  const tags = getItemWordbookTags(item)
  return tags.find(tag => tag.wordbookId === item.wordbookId) ?? tags[0] ?? null
}

const loading = ref(!learningSnapshot.value.bookmarksReady)
const loadError = ref('')
const contentSettled = ref(false)
let loadPromise: Promise<void> | undefined
let generation = 0
// Existing rows may participate in route entry; late rows use one local handoff instead.
const rowsAtEntry = learningSnapshot.value.bookmarksReady

function localDateKey(value: string): string {
  const date = new Date(value)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function relativeDayLabel(value: string, now = new Date()): string {
  const date = new Date(value)
  const dayKey = localDateKey(value)
  const todayKey = localDateKey(now.toISOString())
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const yesterdayKey = localDateKey(yesterday.toISOString())

  if (dayKey === todayKey)
    return '今天'
  if (dayKey === yesterdayKey)
    return '昨天'

  const yearLabel = date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}年`
  return `${yearLabel}${date.getMonth() + 1}月${date.getDate()}日`
}

function groupSavedTracks(
  bookmarks: LearningDataSnapshot['bookmarks'],
  wordTracks: SavedWordEntry[],
): SavedTrackGroup[] {
  const bookmarksByWord = new Map<string, LearningDataSnapshot['bookmarks'][number]>()
  for (const bookmark of [...bookmarks].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
    if (!bookmarksByWord.has(bookmark.word))
      bookmarksByWord.set(bookmark.word, bookmark)
  }

  const items = [...bookmarksByWord.values()]
    .map((bookmark) => {
      const tracks = wordTracks.filter(item => item.word === bookmark.word)
      const track = tracks.find(item => (
        item.word === bookmark.word && item.wordbookId === bookmark.wordbookId
      )) ?? tracks[0]
      return track ? { ...bookmark, track, tracks } : null
    })
    .filter((item): item is SavedTrackItem => item !== null)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  const groups: SavedTrackGroup[] = []
  for (const item of items) {
    const dayKey = localDateKey(item.createdAt)
    let group = groups[groups.length - 1]
    if (!group || group.heading !== dayKey) {
      group = { dayKey, heading: dayKey, items: [] }
      groups.push(group)
    }
    group.items.push(item)
  }

  return groups.map(group => ({
    ...group,
    heading: relativeDayLabel(group.items[0].createdAt),
  }))
}

const savedGroups = computed(() => {
  let order = 1
  const entries: SavedWordEntry[] = [
    ...learningSnapshot.value.wordTracks.map(track => ({
      wordbookId: track.wordbookId,
      word: track.word,
      senses: track.senses,
      meaning: track.meaning,
      locked: false,
    })),
    // Saved words stay listed after an entitlement ends, with a lock (Client ADR 0043 §2).
    ...learningSnapshot.value.lockedWords.map(word => ({ ...word, locked: true })),
  ]
  return groupSavedTracks(learningSnapshot.value.bookmarks, entries).map(group => ({
    ...group,
    motionIndex: Math.min(order++, 7),
    items: group.items.map(item => ({ ...item, motionIndex: Math.min(order++, 7) })),
  }))
})
const hasUnrenderableBookmarks = computed(() => {
  const uniqueWords = new Set(learningSnapshot.value.bookmarks.map(bookmark => bookmark.word))
  const renderedCount = savedGroups.value.reduce((count, group) => count + group.items.length, 0)
  return renderedCount < uniqueWords.size
})
const savedViewState = computed(() => {
  if (loginRequired.value)
    return 'login'
  if (!learningSnapshot.value.bookmarksReady)
    return loading.value || !loadError.value ? 'loading' : 'error'
  if (learningSnapshot.value.bookmarks.length === 0)
    return 'empty'
  if (savedGroups.value.length)
    return 'list'
  return loading.value || !contentSettled.value ? 'loading' : 'error'
})
const statusCopy = computed(() => {
  if (savedViewState.value === 'empty') {
    return {
      title: '还没有收藏单词',
      description: '在词卡上轻点心形，就会收进这里',
    }
  }
  if (hasUnrenderableBookmarks.value)
    return { title: '收藏的词条内容暂时不可用', description: '' }
  return { title: '收藏没有载入', description: '' }
})
const savedPlaceholderDrawn = computed(() => savedViewState.value === 'empty' || savedViewState.value === 'error')
const wordbookSheetOpen = ref(false)
const wordbookSheetWord = ref('')
const wordbookSheetOptions = ref<Array<{
  wordbookId: WordbookId
  title: string
}>>([])
const { motionClasses } = usePageBlurTransition('saved', () => (
  account.sessionConfirmation.value !== 'checking' && account.sessionConfirmation.value !== 'unavailable'
))
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

async function loadBookmarks(force = false) {
  if (loadPromise)
    return loadPromise

  const version = generation
  const request = (async () => {
    loading.value = true
    loadError.value = ''
    try {
      await bootstrapApplication({ force })
      if (version !== generation || loginRequired.value)
        return
      await learning.loadBookmarks()
    }
    catch {
      if (version === generation)
        loadError.value = account.isAuthenticated.value ? '暂时无法加载收藏，请稍后重试。' : '登录后查看你的收藏。'
    }
    finally {
      if (version === generation) {
        contentSettled.value = true
        loading.value = false
      }
    }
  })().finally(() => {
    if (version === generation)
      loadPromise = undefined
  })
  loadPromise = request
  return request
}

watch(() => [account.currentAccount.value?.id, loginRequired.value], () => {
  generation++
  loadPromise = undefined
  loadError.value = ''
  contentSettled.value = false
  loading.value = false
  wordbookSheetOpen.value = false
  if (!loginRequired.value)
    void loadBookmarks()
}, { flush: 'sync' })

function openWord(word: string, wordbookId: string) {
  if (isLockedWord(learningSnapshot.value.lockedWords, { wordbookId, word })) {
    openWordbookUnlock(wordbookId)
    return
  }
  uni.navigateTo({
    url: `/pages/session/index?word=${encodeURIComponent(word)}&wordbook=${encodeURIComponent(wordbookId)}`,
  })
}

function openWordbookSheet(item: SavedTrackItem) {
  wordbookSheetWord.value = item.word
  wordbookSheetOptions.value = getItemWordbookTags(item).map(tag => ({
    wordbookId: tag.wordbookId,
    title: tag.title,
  }))
  wordbookSheetOpen.value = true
}

function closeWordbookSheet() {
  wordbookSheetOpen.value = false
}

function selectWordbook(wordbookId: WordbookId) {
  wordbookSheetOpen.value = false
  openWord(wordbookSheetWord.value, wordbookId)
}

onLoad(() => void loadBookmarks())
onShow(() => void loadBookmarks())
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell active-nav="saved" :header-scrolled="headerScrolled">
    <view
      class="saved-page flex flex-col ctxa-page-motion"
      :class="motionClasses"
    >
      <view
        class="saved-page__intro ctxa-motion-layer ctxa-stagger-0"
      >
        <CtxaStatusTitle title="我的收藏" />
        <text class="saved-page__copy mt-ctxa-2">
          收藏的单词，随时继续语境练习。
        </text>
        <text v-if="savedViewState === 'list'" class="saved-page__tag-hint">
          标签表示单词所属的词本。
        </text>
      </view>

      <!-- Empty or failed: no list surface; the drawing sits in the room left on the page. -->
      <view
        class="ctxa-stagger-1"
        :class="[
          { 'ctxa-motion-layer': !rowsAtEntry },
          savedPlaceholderDrawn ? 'min-h-[360px] flex flex-1 flex-col items-center justify-center pb-ctxa-5 text-center' : 'saved-list',
        ]"
        aria-label="已收藏单词"
      >
        <view v-if="savedViewState === 'login'" class="min-h-[220px] flex flex-col items-start justify-center gap-ctxa-3 p-ctxa-5">
          <text class="text-[19px] text-ctxa-ink font-700 leading-[1.4]">
            你的复习清单
          </text>
          <text class="text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            登录后可查看收藏的单词。
          </text>
          <view class="mt-ctxa-2 max-w-[240px] w-full">
            <CtxaButton @click="openLogin">
              登录
            </CtxaButton>
          </view>
        </view>

        <view
          v-else-if="savedViewState === 'loading'"
          class="flex flex-col"
          aria-label="收藏加载中"
        >
          <view class="px-ctxa-4 pt-ctxa-4">
            <view class="h-[18px] w-[64px] rounded-ctxa-xs bg-ctxa-surface-strong" />
          </view>
          <view v-for="row in 3" :key="row" class="min-h-[104px] flex flex-col justify-center gap-ctxa-2 px-ctxa-4 py-ctxa-3">
            <view class="h-[32px] w-[54%] rounded-ctxa-xs bg-ctxa-surface-strong" />
            <view class="h-[20px] w-[72%] rounded-ctxa-xs bg-ctxa-surface-strong" />
          </view>
        </view>

        <view
          v-else-if="savedPlaceholderDrawn"
          class="flex flex-col items-center"
          :role="savedViewState === 'error' ? 'alert' : undefined"
        >
          <CtxaEmptyIllustration shape="cards" :mark="savedViewState === 'error' ? 'offline' : 'heart'" :width="260" />
          <text class="mt-ctxa-3 block text-[19px] text-ctxa-ink font-700 leading-[1.35]">
            {{ statusCopy.title }}
          </text>
          <text v-if="statusCopy.description" class="mt-ctxa-2 block text-[16px] text-ctxa-ink-secondary leading-[1.55]">
            {{ statusCopy.description }}
          </text>
          <view v-if="savedViewState === 'error'" class="mt-ctxa-4 w-[240px]">
            <CtxaButton variant="secondary" @click="loadBookmarks(true)">
              重新载入
            </CtxaButton>
          </view>
        </view>

        <view
          v-else
          class="saved-list__content"
          :class="{ 'ctxa-content-reveal': !rowsAtEntry }"
        >
          <template v-for="group in savedGroups" :key="group.heading">
            <view :class="{ 'ctxa-motion-layer': rowsAtEntry }" :style="{ '--stagger-index': group.motionIndex }">
              <text class="saved-group__heading block p-ctxa-4 pb-0 text-[13px] text-ctxa-ink-tertiary leading-[1.4]">
                {{ group.heading }}
              </text>
            </view>
            <view
              v-for="item in group.items"
              :key="`${item.wordbookId}:${item.word}`"
              class="saved-item"
              :class="{ 'ctxa-motion-layer': rowsAtEntry }"
              :style="{ '--stagger-index': item.motionIndex }"
              hover-class="saved-item--pressed"
              role="button"
              tabindex="0"
              :aria-label="item.track.locked ? `${item.word}，需要词本权益` : `学习 ${item.word}`"
              @tap="openWord(item.word, item.track.wordbookId)"
            >
              <view class="saved-item__content relative min-w-0 flex flex-1 flex-col gap-[5px] pr-[66px]">
                <view class="min-w-0 flex items-center gap-[8px]">
                  <text class="ctxa-type-word [overflow-wrap:anywhere] min-w-0 text-[32px] leading-[1.25]">
                    {{ item.word }}
                  </text>
                  <view v-if="item.track.locked" class="i-ph-lock-simple h-[18px] w-[18px] flex-none text-ctxa-accent" aria-hidden="true" />
                </view>
                <view class="saved-item__wordbook-tags absolute right-0 top-0 max-w-[116px] flex items-center justify-end gap-1">
                  <view
                    v-if="getPrimaryWordbookTag(item)"
                    class="saved-item__wordbook-tag min-w-0 inline-flex items-center border border-ctxa-line-strong rounded-ctxa-sm border-solid px-[6px] py-[2px] text-[10px] text-ctxa-ink-secondary font-700 leading-[1.4]"
                    role="img"
                    :aria-label="getPrimaryWordbookTag(item)!.title"
                  >
                    <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                      {{ getPrimaryWordbookTag(item)!.title }}
                    </text>
                  </view>
                  <view
                    v-if="getItemWordbookTags(item).length > 1"
                    class="saved-item__wordbook-tag saved-item__wordbook-tag--more inline-flex cursor-pointer items-center whitespace-nowrap border border-ctxa-line-strong rounded-ctxa-sm border-solid px-[6px] py-[2px] text-[10px] text-ctxa-accent-strong font-700 leading-[1.4] transition-[color,border-color] duration-160"
                    hover-class="saved-item__wordbook-tag--pressed"
                    hover-stop-propagation
                    role="button"
                    tabindex="0"
                    :aria-label="`选择 ${item.word} 的词本`"
                    @tap.stop="openWordbookSheet(item)"
                  >
                    +{{ getItemWordbookTags(item).length - 1 }}
                  </view>
                </view>
                <view
                  v-if="item.track.senses.length > 0"
                  class="min-w-0 flex flex-col gap-[2px]"
                  aria-label="词性与释义"
                >
                  <view
                    v-for="(sense, index) in item.track.senses"
                    :key="`${sense.partOfSpeech}-${index}`"
                    class="min-w-0 flex items-baseline gap-ctxa-2"
                  >
                    <text class="flex-none text-[13px] text-ctxa-accent-strong font-700 leading-[1.4]">
                      {{ sense.partOfSpeech }}
                    </text>
                    <text class="min-w-0 flex-1 text-[16px] text-ctxa-ink-secondary leading-[1.35]">
                      {{ sense.meaning }}
                    </text>
                  </view>
                </view>
                <text
                  v-else
                  class="min-w-0 text-[16px] text-ctxa-ink-secondary leading-[1.35]"
                >
                  {{ item.track.meaning }}
                </text>
              </view>
            </view>
          </template>
          <view v-if="hasUnrenderableBookmarks" class="min-h-[104px] flex flex-col justify-center gap-ctxa-2 px-ctxa-4 py-ctxa-3" role="status">
            <template v-if="loading || !contentSettled">
              <view class="h-[32px] w-[54%] rounded-ctxa-xs bg-ctxa-surface-strong" />
              <view class="h-[20px] w-[72%] rounded-ctxa-xs bg-ctxa-surface-strong" />
            </template>
            <template v-else>
              <text class="text-[14px] text-ctxa-ink-secondary">
                部分收藏词条暂不可用。
              </text>
              <CtxaButton variant="quiet" :block="false" @click="loadBookmarks(true)">
                重新载入
              </CtxaButton>
            </template>
          </view>
        </view>
      </view>
    </view>

    <CtxaBottomSheet
      :open="wordbookSheetOpen"
      :title="`${wordbookSheetWord} · 词本`"
      @close="closeWordbookSheet"
    >
      <view class="mb-ctxa-2 mt-ctxa-1 flex flex-col overflow-hidden rounded-ctxa-md bg-ctxa-surface-muted">
        <view
          v-for="option in wordbookSheetOptions"
          :key="option.wordbookId"
          class="saved-wordbook-option m-0 box-border h-[56px] w-full flex cursor-pointer items-center gap-ctxa-3 border-0 border-b border-ctxa-line rounded-none border-solid bg-transparent px-ctxa-4 py-0"
          role="button"
          tabindex="0"
          :aria-label="`进入${option.title}学习`"
          hover-class="saved-wordbook-option--pressed"
          @tap="selectWordbook(option.wordbookId)"
        >
          <text class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[16px] text-ctxa-ink font-700">
            {{ option.title }}
          </text>
          <view class="i-hugeicons-arrow-right-01 text-[16px] text-ctxa-accent-strong" aria-hidden="true" />
        </view>
      </view>
    </CtxaBottomSheet>
  </CtxaAppShell>
</template>

<style scoped>
.saved-page {
  width: 100%;
  flex: 1;
  padding: var(--ctxa-space-6) 18px var(--ctxa-space-8);
}

.saved-page__intro {
  display: flex;
  flex-direction: column;
  gap: var(--ctxa-space-1);
  margin-bottom: var(--ctxa-space-6);
}

.saved-page__copy {
  max-width: 330px;
  color: var(--ctxa-ink-secondary);
  font-size: 16px;
  line-height: 1.65;
}

.saved-page__tag-hint {
  max-width: 330px;
  color: var(--ctxa-ink-tertiary);
  font-size: 10px;
  line-height: 1.4;
}

.saved-list {
  overflow: hidden;
  border-radius: var(--ctxa-radius-md);
  background: var(--ctxa-surface);
  box-shadow: var(--ctxa-shadow-card-soft);
}

.saved-item {
  display: flex;
  width: 100%;
  min-height: 104px;
  align-items: center;
  justify-content: space-between;
  gap: var(--ctxa-space-3);
  margin: 0;
  padding: var(--ctxa-space-3) var(--ctxa-space-4);
  border: 0;
  border-bottom: 1px solid var(--ctxa-line);
  border-radius: 0;
  background: transparent;
  color: var(--ctxa-ink);
  text-align: left;
  cursor: pointer;
  transition: background-color 160ms var(--ctxa-ease);
}

/* scoped: hover-class applies this only while pressed. One layer: the row background alone changes. */
.saved-item--pressed {
  background: var(--ctxa-surface-muted);
}

.saved-item:last-child {
  border-bottom: 0;
}

/* #ifdef H5 */
.saved-item:focus-visible {
  position: relative;
  z-index: 1;
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}
/* #endif */

.saved-item__wordbook-tag--more {
  border-style: dashed;
}

/* scoped: hover-class applies this only while pressed. */
.saved-item__wordbook-tag--pressed {
  color: var(--ctxa-accent-strong);
  border-color: var(--ctxa-accent);
}

/* #ifdef H5 */
.saved-item__wordbook-tag--more:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: 2px;
}
/* #endif */

.saved-wordbook-option:last-child {
  border-bottom: 0;
}

.saved-wordbook-option--pressed {
  background: var(--ctxa-surface-strong);
}

/* #ifdef H5 */
.saved-wordbook-option:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: -2px;
}
/* #endif */

.saved-page__note {
  display: block;
  margin-top: var(--ctxa-space-4);
  color: var(--ctxa-ink-tertiary);
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
}
</style>
