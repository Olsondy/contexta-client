<script setup lang="ts">
import type { SessionChoicePresentation, SessionQuestionPresentation } from '@/domain/session-presentation'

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

const instance = getCurrentInstance()

/** Distance from the top of this block to a choice, or null when it cannot be measured. */
function measureChoice(choiceId: string): Promise<number | null> {
  const index = props.question.choices.findIndex(choice => choice.id === choiceId)
  if (index < 0)
    return Promise.resolve(null)
  return new Promise((resolve) => {
    uni.createSelectorQuery()
      .in(instance?.proxy)
      .select('.question-body')
      .boundingClientRect()
      .select(`.choice-slot--${index}`)
      .boundingClientRect()
      .exec((rects: ({ top?: number } | null)[]) => {
        const [body, slot] = rects ?? []
        resolve(typeof body?.top === 'number' && typeof slot?.top === 'number' ? slot.top - body.top : null)
      })
  })
}
defineExpose({ measureChoice })

function judgmentAriaLabel(choice: SessionChoicePresentation): string {
  if (!props.answered)
    return choice.label
  const selected = !props.revealed && props.selectedChoiceId === choice.id
  if (choice.correct)
    return selected ? `${choice.label}，你的选择，正确答案` : `${choice.label}，正确答案`
  return selected ? `${choice.label}，你的选择，错误` : choice.label
}

function judgmentMarkClass(choice: SessionChoicePresentation): string {
  if (!props.answered || !props.animateResult)
    return ''
  if (choice.correct)
    return 'animate-settle-in'
  return props.selectedChoiceId === choice.id ? 'animate-head-shake' : ''
}
</script>

<template>
  <view id="answer-comparison" class="question-body">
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

      <view
        class="choice-list flex"
        :class="question.questionType === 'true-false.v1' ? 'choice-list--judgment mt-[20px] flex-row justify-center gap-[28px]' : 'mt-[17px] flex-col gap-ctxa-2'"
      >
        <template v-if="question.questionType === 'true-false.v1'">
          <view
            v-for="(choice, index) in question.choices"
            :key="choice.id"
            class="judgment-option box-border h-[64px] w-[104px] flex cursor-pointer items-center justify-center rounded-ctxa-sm"
            :class="[`choice-slot--${index}`, {
              'judgment-option--selected': !answered && selectedChoiceId === choice.id,
              'judgment-option--correct': answered && choice.correct,
              'judgment-option--incorrect': answered && selectedChoiceId === choice.id && !choice.correct,
              'judgment-option--dimmed': answered && !choice.correct && selectedChoiceId !== choice.id,
              'judgment-option--disabled': disabled,
            }]"
            role="button"
            :tabindex="disabled ? -1 : 0"
            :aria-disabled="disabled"
            :aria-pressed="!revealed && selectedChoiceId === choice.id"
            :aria-label="judgmentAriaLabel(choice)"
            @tap="emit('choose', choice.id)"
          >
            <view class="judgment-option__ring box-border h-[48px] w-[48px] flex items-center justify-center border border-ctxa-line rounded-ctxa-round border-solid bg-transparent text-[20px] text-ctxa-ink-secondary" aria-hidden="true">
              <view :class="judgmentMarkClass(choice)">
                <view v-if="choice.id === 'true'" class="i-hugeicons-tick-01" />
                <view v-else class="i-hugeicons-multiplication-sign" />
              </view>
            </view>
          </view>
        </template>
        <template v-else>
          <!-- The slot, not the row, is measured: a pressed row is scaled. -->
          <view v-for="(choice, index) in question.choices" :key="choice.id" :class="`choice-slot--${index}`">
            <CtxaChoiceRow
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
        </template>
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

.judgment-option--disabled {
  cursor: default;
}

.judgment-option--dimmed {
  opacity: 0.62;
}

.judgment-option__ring {
  transition: transform 160ms var(--ctxa-ease), border-color 160ms var(--ctxa-ease);
}

.judgment-option--selected .judgment-option__ring {
  border: 2px solid var(--ctxa-accent);
  color: var(--ctxa-accent-strong);
}

.judgment-option--correct .judgment-option__ring {
  border: 2px solid var(--ctxa-positive);
  color: var(--ctxa-positive);
}

.judgment-option--incorrect .judgment-option__ring {
  border: 2px dashed var(--ctxa-negative);
  color: var(--ctxa-negative);
}

/* #ifdef H5 */
/* Keyboard focus follows the visible circle; tapping must not frame the rectangular hit area. */
.judgment-option:focus-visible .judgment-option__ring {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: 4px;
}
/* #endif */

.judgment-option:active:not(.judgment-option--disabled) .judgment-option__ring {
  transform: scale(0.94);
}

@media (prefers-reduced-motion: reduce) {
  .judgment-option:active:not(.judgment-option--disabled) .judgment-option__ring {
    transform: none;
  }
}
</style>
