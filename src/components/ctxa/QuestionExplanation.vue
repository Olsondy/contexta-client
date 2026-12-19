<script setup lang="ts">
import type { SessionQuestionPresentation } from '@/domain/session-presentation'

// The fixed explanation of an answered question, shared by practice and the challenge page.
const props = defineProps<{ question: SessionQuestionPresentation }>()

const correctChoice = computed(() => props.question.choices.find(choice => choice.correct) ?? null)
const closestDistractor = computed(() => props.question.choices.find(choice => (
  choice.id === props.question.solution?.closestDistractorChoiceId
)) ?? null)
</script>

<template>
  <view>
    <view v-if="question.solution" class="analysis-section analysis-section--context border-b border-ctxa-line border-b-solid px-[2px] pb-[28px] pt-[8px]">
      <text class="analysis-section__title block text-[19px] text-ctxa-ink font-700 leading-[1.45]">
        语境核心要点
      </text>
      <text class="analysis-section__copy mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-[1.7]">
        {{ question.solution.contextAnalysis }}
      </text>
    </view>

    <view v-if="question.questionType === 'single-choice.v1' && question.solution" class="analysis-section border-b border-ctxa-line border-b-solid px-[2px] pb-[28px] pt-[26px]">
      <text class="analysis-section__title block text-[19px] text-ctxa-ink font-700 leading-[1.45]">
        逐项解析
      </text>
      <view class="option-analysis-list mt-[14px] border-t border-ctxa-line border-t-solid">
        <view
          v-for="(choice, index) in question.choices"
          :key="choice.id"
          class="option-analysis border-b border-ctxa-line border-b-solid px-0 py-ctxa-4"
        >
          <view class="option-analysis__heading flex items-start gap-[10px]">
            <text class="option-analysis__marker h-[28px] w-[28px] inline-flex flex-none items-center justify-center rounded-ctxa-xs bg-ctxa-surface-strong text-[13px] text-ctxa-ink-secondary font-700">
              {{ String.fromCharCode(65 + index) }}
            </text>
            <view class="option-analysis__term min-w-0 flex-1">
              <text class="option-analysis__word block text-[16px] font-700 leading-[1.35]">
                {{ choice.label }}
              </text>
              <text class="option-analysis__translation mt-[3px] block text-[15px] text-ctxa-ink-secondary leading-[1.5]">
                {{ choice.translation }}
              </text>
            </view>
            <text v-if="choice.correct" class="option-analysis__status flex-none text-[12px] text-ctxa-positive font-700 leading-[1.5]">
              正确答案
            </text>
            <text
              v-else-if="choice.id === question.solution?.closestDistractorChoiceId"
              class="option-analysis__status flex-none text-[12px] text-ctxa-accent-strong font-700 leading-[1.5]"
            >
              最强迷惑项
            </text>
            <text v-else class="option-analysis__status flex-none text-[12px] text-ctxa-ink-tertiary font-700 leading-[1.5]">
              可排除
            </text>
          </view>
          <text class="option-analysis__copy ml-[38px] mt-[10px] block text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            {{ choice.analysis }}
          </text>
        </view>
      </view>
    </view>

    <view v-if="correctChoice && closestDistractor && question.solution?.distractorComparison" class="analysis-section analysis-section--comparison mt-[26px] rounded-ctxa-sm bg-ctxa-surface-muted px-[16px] py-[18px]">
      <text class="analysis-section__title block text-[19px] text-ctxa-accent-strong font-700 leading-[1.45]">
        最强迷惑项对比
      </text>
      <text class="analysis-section__copy mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-[1.7]">
        {{ question.solution.distractorComparison.overview }}
      </text>
      <view class="comparison-points mt-ctxa-4 border-b border-t border-ctxa-line-strong border-b-solid border-t-solid">
        <view class="comparison-point comparison-point--correct px-0 py-[14px]">
          <text class="comparison-point__label block text-[14px] text-ctxa-ink font-700">
            正确项 · {{ correctChoice.label }}
          </text>
          <text class="comparison-point__copy mt-[6px] block text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            {{ question.solution.distractorComparison.correctPoint }}
          </text>
        </view>
        <view class="comparison-point px-0 py-[14px]">
          <text class="comparison-point__label block text-[14px] text-ctxa-ink font-700">
            迷惑项 · {{ closestDistractor.label }}
          </text>
          <text class="comparison-point__copy mt-[6px] block text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            {{ question.solution.distractorComparison.distractorPoint }}
          </text>
        </view>
      </view>
      <text class="comparison-conclusion mt-[14px] block text-[16px] text-ctxa-ink font-700 leading-[1.65]">
        {{ question.solution.distractorComparison.conclusion }}
      </text>
    </view>
  </view>
</template>

<style scoped>
.option-analysis:last-child {
  border-bottom: 0;
}

.option-analysis__word {
  overflow-wrap: anywhere;
}

.comparison-point + .comparison-point {
  border-top: 1px solid var(--ctxa-line);
}

.comparison-point--correct .comparison-point__label {
  color: var(--ctxa-positive);
}
</style>
