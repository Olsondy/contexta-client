<script setup lang="ts">
import type { SessionQuestionPresentation } from '@/domain/session-presentation'
import { blankChoiceState } from '@/domain/session-presentation'

// The context passage, the question and its choices, shared by practice and the challenge page
// (Client ADR 0044 §5). Answering, saving and navigation stay with the page.
const props = withDefaults(defineProps<{
  question: SessionQuestionPresentation
  sourceLabel: string
  translationsOpen: boolean
  selectedChoiceId: string | null
  /** The solution is shown: correct and incorrect marks appear. */
  answered: boolean
  /** The learner revealed the answer instead of choosing. */
  revealed?: boolean
  disabled: boolean
  /** The context's frozen audio, or null when it has none. */
  audioId?: string | null
  audio: { id: string | null, status: 'idle' | 'loading' | 'playing' }
  /** False when an earlier result is shown again, so its marks do not replay. */
  animateResult?: boolean
}>(), { animateResult: true })

const emit = defineEmits<{
  choose: [choiceId: string]
  toggleTranslations: []
  play: [audioAssetId: string]
}>()

const blank = computed(() => blankChoiceState({
  choices: props.question.choices,
  selectedChoiceId: props.selectedChoiceId,
  answered: props.answered,
  revealed: Boolean(props.revealed),
}))
</script>

<template>
  <view id="answer-comparison">
    <view class="passage mt-ctxa-2 border-b border-ctxa-line border-b-solid px-[2px] pb-ctxa-6 pt-0">
      <view class="passage__meta min-h-[44px] flex items-center justify-between gap-ctxa-3">
        <text class="passage__source block min-w-0 flex-1 text-[12px] text-ctxa-accent-strong font-700 tracking-[0.08em]">
          {{ sourceLabel }}
        </text>
        <CtxaAudioPlay v-if="audioId" label="播放题目语境" :status="audio.id === audioId ? audio.status : 'idle'" @play="emit('play', audioId)" />
        <view
          class="translation-assist m-0 min-h-[44px] min-w-[44px] inline-flex flex-none items-center justify-center gap-[5px] border-0 bg-transparent px-ctxa-2 py-0 text-[13px] font-700 -mr-ctxa-2"
          :class="translationsOpen ? 'translation-assist--active text-ctxa-accent-strong' : 'text-ctxa-ink-secondary'"
          role="button"
          tabindex="0"
          :aria-label="translationsOpen ? '隐藏题目中文辅助' : '显示题目中文辅助'"
          :aria-expanded="translationsOpen"
          aria-controls="answer-comparison"
          @tap="emit('toggleTranslations')"
        >
          <view class="i-hugeicons-translate" aria-hidden="true" />
          <text>{{ translationsOpen ? '隐藏中文' : '中文辅助' }}</text>
        </view>
      </view>
      <text class="passage__text block text-[16px] text-ctxa-ink leading-[1.72]">
        <text
          v-for="(segment, index) in question.segments"
          :key="`${question.questionId}-${index}`"
          :class="{ 'ctxa-text-highlight': segment.type === 'target' }"
        >
          {{ segment.text }}
        </text>
      </text>
      <view v-if="translationsOpen" class="translation-disclosure mt-[8px]" data-animate style="--stagger: 0">
        <view class="translation-disclosure__inner min-h-0 overflow-hidden">
          <text
            class="translation-disclosure__text passage__translation block text-[16px] text-ctxa-ink-secondary leading-[1.65]"
          >
            {{ question.translation }}
          </text>
        </view>
      </view>
    </view>

    <view class="question-block">
      <text class="question-title mt-[23px] block text-[16px] font-700 leading-[1.5]">
        {{ question.prompt }}
      </text>
      <view v-if="translationsOpen" class="translation-disclosure mt-[8px]" data-animate style="--stagger: 0">
        <view class="translation-disclosure__inner min-h-0 overflow-hidden">
          <text class="translation-disclosure__text question-translation block text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            {{ question.promptTranslation }}
          </text>
        </view>
      </view>

      <view v-if="question.questionType === 'true-false.v1'" class="mt-[20px]">
        <CtxaBlankChoice
          before="这句话"
          after="符合原文？"
          :options="question.choices"
          :value="blank.value"
          :status="blank.status"
          :disabled="disabled"
          :animate-result="animateResult"
          @choose="emit('choose', $event)"
        />
      </view>
      <view v-else class="choice-list mt-[17px] flex flex-col gap-ctxa-2">
        <CtxaChoiceRow
          v-for="(choice, index) in question.choices"
          :key="choice.id"
          :label="choice.label"
          :hint="choice.translation"
          :hint-visible="translationsOpen"
          :marker="String.fromCharCode(65 + index)"
          :selected="selectedChoiceId === choice.id"
          :correct="answered && choice.correct"
          :incorrect="answered && selectedChoiceId === choice.id && !choice.correct"
          :disabled="disabled"
          :animate-result="animateResult"
          @click="emit('choose', choice.id)"
        />
      </view>
    </view>
  </view>
</template>

<style scoped>
.translation-assist {
  transition: color 180ms ease, transform 180ms var(--ctxa-ease);
}

.translation-assist:active {
  transform: scale(0.96);
}

.translation-assist:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: -2px;
}
</style>
