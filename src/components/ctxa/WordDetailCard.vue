<script setup lang="ts">
import type { LearningWordTrack, WordFrequencyLevel } from '@/domain/learning-content'
import { computed, ref, watch } from 'vue'
import { useScrollEnd } from '@/composables/useScrollEnd'
import { learningPriorityMeta } from '@/domain/learning-priority'
import { relatedVocabularyPreview } from '@/domain/related-vocabulary'
import { wordDisplaySize, wordPronunciations } from '@/domain/word-display'

interface AudioState {
  id: string | null
  status: 'idle' | 'loading' | 'playing'
}

interface LikeState {
  visible: boolean
  count: number | null
  liked: boolean
  disabled: boolean
}

// WeChat wraps a component in a host node with no size; without it the root cannot fill its parent.
defineOptions({ options: { virtualHost: true } })

const props = defineProps<{
  track: LearningWordTrack
  saved: boolean
  priority: WordFrequencyLevel | null
  /** Only the centred card takes actions; neighbours are previews that slide in. */
  live: boolean
  savingBookmark?: boolean
  audio?: AudioState
  like?: LikeState | null
}>()

const emit = defineEmits<{
  save: []
  collapse: []
  priority: []
  related: []
  play: [assetId: string]
  like: []
  retry: []
}>()

const READING_LINE_WIDTHS = ['100%', '94%', '98%', '90%', '96%', '56%']

const revoked = computed(() => props.track.availability === 'revoked')
const priorityMeta = computed(() => (props.priority ? learningPriorityMeta[props.priority] : null))
const relatedVocabulary = computed(() => (revoked.value ? [] : props.track.relatedVocabulary))
const detail = computed(() => (revoked.value ? undefined : props.track.detail))
// The row keeps its place while the card is read, so the reading below does not move down afterwards.
const relatedRowShown = computed(() => detail.value === 'pending' || relatedVocabulary.value.length > 0)
const relatedPreview = computed(() => relatedVocabularyPreview(relatedVocabulary.value))
const pronunciations = computed(() => wordPronunciations(props.track.phonetics))
const readingParagraphs = computed(() => {
  const word = props.track
  if (word.cardReading?.paragraphs.length)
    return word.cardReading.paragraphs
  if (!word.question)
    return []
  return [{
    segments: [
      { type: 'text' as const, text: word.question.passageBefore },
      { type: 'target' as const, text: word.question.highlightedText },
      { type: 'text' as const, text: word.question.passageAfter },
    ],
    translationZh: word.question.translation,
  }]
})
const wordSize = computed(() => wordDisplaySize(props.track.word))

// The heart pops only after this learner's tap, not every time the card is rebuilt after a swipe.
const savePopped = ref(false)
function onSave() {
  if (!props.live)
    return
  savePopped.value = !props.saved
  emit('save')
}

function audioStatus(assetId: string | null | undefined) {
  return assetId && props.audio?.id === assetId ? props.audio.status : 'idle'
}

// A card reading is almost always longer than the view: start with the bottom fade shown, so a card
// rebuilt after a swipe does not flash it in.
const readingEnd = useScrollEnd({ viewport: '.ctxa-word-detail-card__reading', content: '.ctxa-word-detail-card__reading-content' }, { atEnd: false })
watch(() => [props.track.word, props.track.availability, props.track.detail], () => void readingEnd.measure(), { immediate: true })
</script>

<template>
  <view class="ctxa-word-detail-card absolute bottom-0 left-0 right-0 top-0 flex flex-col overflow-hidden px-[18px] pb-[14px] pt-[16px]" :aria-hidden="!live">
    <!-- Header row: the word, saving, and the way back to the group. -->
    <view class="h-[44px] min-w-0 flex flex-none items-center gap-[4px]">
      <text
        class="ctxa-type-word min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-ctxa-ink leading-[1.2]"
        :style="{ 'font-size': `${wordSize}px` }"
      >
        {{ track.word }}
      </text>
      <view
        class="ctxa-press h-[44px] w-[44px] flex flex-none items-center justify-center"
        :style="{ color: saved ? 'var(--ctxa-favourite)' : 'var(--ctxa-ink-secondary)' }"
        role="button"
        :aria-label="saved ? '取消收藏' : '收藏单词'"
        :aria-pressed="saved"
        :aria-disabled="savingBookmark ? 'true' : undefined"
        @tap.stop="onSave"
      >
        <view class="ctxa-press__icon" aria-hidden="true">
          <view v-if="saved" key="saved" class="i-ph-heart-fill h-[20px] w-[20px]" :class="{ 'animate-bookmark-pop': savePopped }" />
          <view v-else key="unsaved" class="i-ph-heart h-[20px] w-[20px]" />
        </view>
      </view>
      <view
        class="ctxa-press mr-[-10px] h-[44px] w-[44px] flex flex-none items-center justify-center text-ctxa-ink"
        role="button"
        aria-label="收起"
        @tap.stop="live && emit('collapse')"
      >
        <view class="ctxa-press__icon i-ph-arrows-in-simple-bold h-[20px] w-[20px]" aria-hidden="true" />
      </view>
    </view>

    <!-- The phonetics tuck 14px under the word, so word and phonetics sit exactly as in the practice header. -->
    <view class="mt-[-14px] max-w-full flex flex-none flex-nowrap items-center gap-[8px] overflow-hidden" aria-label="单词音标">
      <view v-for="option in pronunciations" :key="option.accent" class="min-h-[40px] inline-flex flex-none items-center gap-[3px]">
        <text v-if="pronunciations.length > 1" class="text-[11.5px] text-ctxa-accent-strong font-700">
          {{ option.label }}
        </text>
        <text class="[font-family:var(--ctxa-font-phonetic)] text-[11.5px] text-ctxa-ink-secondary tracking-[-0.02em]">
          {{ option.phonetic }}
        </text>
        <CtxaAudioPlay
          v-if="option.audioAssetId && !revoked"
          :label="`播放${option.accent === 'uk' ? '英式' : '美式'}发音`"
          :status="audioStatus(option.audioAssetId)"
          @play="live && option.audioAssetId && emit('play', option.audioAssetId)"
        />
      </view>
    </view>

    <view class="flex flex-none flex-col gap-[3px]" aria-label="词性与释义">
      <view v-for="(sense, index) in track.senses" :key="`${sense.partOfSpeech}-${index}`" class="min-w-0 flex items-baseline gap-ctxa-2">
        <text class="text-[10px] text-ctxa-accent-strong font-800">
          {{ sense.partOfSpeech }}
        </text>
        <text class="text-[14px] text-ctxa-ink font-700 leading-[1.4]">
          {{ sense.meaning }}
        </text>
      </view>
    </view>

    <!-- Learning priority follows the meanings, next to the other study aid (related words). -->
    <view
      v-if="priorityMeta && priority"
      class="mt-[4px] min-h-[32px] flex flex-none items-center self-start gap-[8px]"
      role="button"
      :aria-label="`${priorityMeta.label}，查看学习建议`"
      @tap.stop="live && emit('priority')"
    >
      <text class="text-[13px] text-ctxa-ink font-700">
        {{ priorityMeta.label }}
      </text>
      <view class="ctxa-word-detail-card__meter flex items-center gap-[2.5px]" :class="`ctxa-word-detail-card__meter--${priority}`" aria-hidden="true">
        <view
          v-for="segment in 3"
          :key="segment"
          class="h-[4px] w-[9px] rounded-ctxa-round bg-ctxa-line-strong"
          :class="{ 'ctxa-word-detail-card__segment--on': segment <= priorityMeta.activeSegments }"
        />
      </view>
      <view class="i-hugeicons-information-circle text-[14px] text-ctxa-ink-tertiary opacity-70" aria-hidden="true" />
    </view>

    <!-- Under the priority row the two 44px-high study rows overlap a little, so both labels keep the same 13px rhythm. -->
    <view v-if="relatedRowShown" class="flex-none" :class="priorityMeta && priority ? 'mt-[-6px]' : 'mt-[2px]'">
      <view v-if="detail === 'pending'" class="min-h-[44px] flex items-center gap-[10px]" aria-hidden="true">
        <text class="flex-none text-[13px] text-ctxa-ink-secondary font-700 leading-[20px]">
          关联词
        </text>
        <view class="h-[12px] w-[46%] rounded-[6px] bg-ctxa-surface-strong" />
      </view>
      <view
        v-else
        class="ctxa-word-detail-card__related mx-[-4px] min-h-[44px] flex items-center gap-[10px] rounded-[10px] px-[4px]"
        hover-class="ctxa-word-detail-card__related--pressed"
        role="button"
        :aria-label="`查看 ${track.word} 的 ${relatedVocabulary.length} 个关联词`"
        @tap.stop="live && emit('related')"
      >
        <view class="min-w-0 flex flex-1 items-baseline gap-[10px]">
          <text class="flex-none text-[13px] text-ctxa-ink-secondary font-700 leading-[20px]">
            关联词
          </text>
          <text class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[14px] text-ctxa-ink-tertiary leading-[20px]">
            {{ relatedPreview }}
          </text>
        </view>
        <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
      </view>
    </view>

    <!-- Source row: the reading's play and like stay here however far the reading scrolls. -->
    <view class="h-[32px] flex flex-none items-center justify-between" :class="relatedRowShown ? 'mt-[4px]' : 'mt-[12px]'">
      <text class="flex-none text-[11.5px] text-ctxa-accent-strong font-700 leading-[16px] tracking-[0.04em]">
        语境阅读 · 非官方内容
      </text>
      <view class="flex items-center gap-[2px]">
        <CtxaAudioPlay
          v-if="track.cardReading?.audioAssetId && !revoked"
          class="relative z-1 my-[-6px]"
          label="播放语境阅读"
          :status="audioStatus(track.cardReading.audioAssetId)"
          @play="live && track.cardReading?.audioAssetId && emit('play', track.cardReading.audioAssetId)"
        />
        <CtxaReadingLike
          v-if="like?.visible"
          class="relative z-1 my-[-6px]"
          plain
          :count="like.count"
          :liked="like.liked"
          :disabled="like.disabled"
          @toggle="live && emit('like')"
        />
      </view>
    </view>

    <view class="relative min-h-0 flex-[1_1_0]">
      <!-- Lines on the pitch of the reading text. -->
      <view v-if="detail === 'pending'" class="pt-[2px]" role="status" aria-busy="true" aria-label="正在准备语境阅读">
        <view v-for="width in READING_LINE_WIDTHS" :key="width" class="h-[26.4px] flex items-center">
          <view class="ctxa-word-detail-card__line h-[14px] rounded-[6px] bg-ctxa-surface-strong" :style="{ width }" />
        </view>
      </view>
      <view v-else-if="detail === 'failed'" class="h-full flex flex-col items-center justify-center gap-ctxa-3" aria-live="polite">
        <text class="text-[16px] text-ctxa-ink-secondary leading-[1.55]">
          语境阅读暂时未能加载
        </text>
        <view class="w-[200px]">
          <CtxaButton variant="secondary" @click="live && emit('retry')">
            重新加载
          </CtxaButton>
        </view>
      </view>
      <scroll-view
        v-else
        class="ctxa-word-detail-card__reading [overscroll-behavior:contain] absolute left-0 top-0 h-full w-full"
        scroll-y
        enhanced
        :show-scrollbar="false"
        role="region"
        aria-label="语境阅读与中文译文，可上下滑动查看完整内容"
        @scroll="readingEnd.onScroll"
      >
        <view class="ctxa-word-detail-card__reading-content pb-[8px] pt-[2px]">
          <template v-if="!revoked">
            <text v-if="track.cardReading?.title?.en" :user-select="true" class="block text-[16px] text-ctxa-ink font-700 leading-[1.4]">
              {{ track.cardReading.title.en }}
            </text>
            <view v-for="(paragraph, paragraphIndex) in readingParagraphs" :key="`en-${paragraphIndex}`">
              <text :user-select="true" class="block text-[16px] text-ctxa-ink font-500 leading-[1.65]" :class="{ 'mt-[8px]': paragraphIndex > 0 || track.cardReading?.title?.en }">
                <text
                  v-for="(segment, segmentIndex) in paragraph.segments"
                  :key="`${paragraphIndex}-${segmentIndex}`"
                  :class="{ 'ctxa-text-highlight': segment.type === 'target' }"
                >
                  {{ segment.text }}
                </text>
              </text>
            </view>
            <view class="mt-[16px] border-0 border-t border-ctxa-line border-solid pt-[2px]">
              <text v-if="track.cardReading?.title?.zh" :user-select="true" class="mt-[14px] block text-[14px] text-ctxa-ink-secondary font-700 leading-[1.4]">
                {{ track.cardReading.title.zh }}
              </text>
              <text
                v-for="(paragraph, paragraphIndex) in readingParagraphs"
                :key="`zh-${paragraphIndex}`"
                :user-select="true"
                class="block text-[13.5px] text-ctxa-ink-secondary leading-[1.6]"
                :class="paragraphIndex === 0 && track.cardReading?.title?.zh ? 'mt-[8px]' : 'mt-[14px]'"
              >
                {{ paragraph.translationZh }}
              </text>
            </view>
          </template>
          <text v-else class="block text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            这份内容已停用。基础词义仍可查看，卡片阅读与练习已不可用。
          </text>
        </view>
      </scroll-view>
      <view
        v-if="!detail"
        class="ctxa-word-detail-card__fade ctxa-word-detail-card__fade--top pointer-events-none absolute left-0 right-[6px] top-0 h-[10px]"
        :class="{ 'ctxa-word-detail-card__fade--hidden': readingEnd.atStart.value }"
        aria-hidden="true"
      />
      <view
        v-if="!detail"
        class="ctxa-word-detail-card__fade ctxa-word-detail-card__fade--bottom pointer-events-none absolute bottom-0 left-0 right-0 h-[16px]"
        :class="{ 'ctxa-word-detail-card__fade--hidden': readingEnd.atEnd.value }"
        aria-hidden="true"
      />
    </view>
  </view>
</template>

<style scoped>
.ctxa-word-detail-card__line {
  background-image: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  background-repeat: no-repeat;
  background-size: 180px 100%;
  animation: ctxa-word-detail-card-line 1.4s ease-in-out infinite;
}

@keyframes ctxa-word-detail-card-line {
  from { background-position: -180px 0; }
  to { background-position: calc(100% + 180px) 0; }
}

.ctxa-word-detail-card__fade {
  background: linear-gradient(to top, transparent, var(--ctxa-surface));
  transition: opacity 160ms ease;
}

.ctxa-word-detail-card__fade--bottom {
  background: linear-gradient(to bottom, transparent, var(--ctxa-surface));
}

.ctxa-word-detail-card__fade--hidden {
  opacity: 0;
}

.ctxa-word-detail-card__meter--low .ctxa-word-detail-card__segment--on {
  background: var(--ctxa-ink-tertiary);
}

.ctxa-word-detail-card__meter--medium .ctxa-word-detail-card__segment--on {
  background: var(--ctxa-accent);
}

.ctxa-word-detail-card__meter--high .ctxa-word-detail-card__segment--on {
  background: var(--ctxa-accent-strong);
}

.ctxa-word-detail-card__related--pressed {
  background: var(--ctxa-surface-muted);
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-word-detail-card__line {
    background-image: none;
    animation: none;
  }

  .ctxa-word-detail-card__fade {
    transition: none;
  }
}
</style>
