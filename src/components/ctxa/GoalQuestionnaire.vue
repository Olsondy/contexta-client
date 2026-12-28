<script setup lang="ts">
import type { GoalAnswer, GoalAnswers } from '@/domain/goal-plan'
import { GOAL_QUESTIONS, isGoalAnswers } from '@/domain/goal-plan'

// `status` is set while the goal plan of the account is unknown or could not be read. The questionnaire
// keeps its real geometry meanwhile, so the arriving copy replaces placeholders in place.
const props = defineProps<{ answers: Partial<GoalAnswers>, saving: boolean, error?: string, status?: 'loading' | 'failed' }>()
const emit = defineEmits<{ change: [answers: Partial<GoalAnswers>], submit: [answers: GoalAnswers], retry: [] }>()
const step = ref(0)
const question = computed(() => GOAL_QUESTIONS[step.value])
const known = computed(() => !props.status)
// Copy only fades in when it replaces placeholders; a questionnaire shown at once keeps its entrance.
const arrived = ref(Boolean(props.status))
watch(() => props.status, (value) => {
  if (value)
    arrived.value = true
})
const placeholderWidths = ['56%', '68%', '80%', '74%']
function choose(value: GoalAnswer) {
  if (known.value && !props.saving)
    emit('change', { ...props.answers, [question.value.key]: value })
}
function next() {
  if (!known.value || props.saving || !props.answers[question.value.key])
    return
  if (step.value === 0)
    step.value = 1
  else if (isGoalAnswers(props.answers))
    emit('submit', props.answers)
}
</script>

<template>
  <view class="flex flex-col" :aria-busy="status === 'loading' ? 'true' : undefined">
    <view class="mb-ctxa-5 min-h-[22px] flex items-center justify-between">
      <view class="flex gap-ctxa-2" :aria-label="known ? `目标设置，第 ${step + 1} 题，共 2 题` : undefined" :aria-hidden="known ? undefined : 'true'">
        <view v-for="index in 2" :key="index" class="goal-bar h-[4px] w-[36px] rounded-ctxa-round" :class="known && index <= step + 1 ? 'bg-ctxa-accent' : 'bg-ctxa-line'" />
      </view>
      <text v-if="known" class="text-[14px] text-ctxa-ink-secondary tabular-nums" :class="{ 'goal-arrive': arrived }">
        {{ step + 1 }} / 2
      </text>
      <view v-else-if="status === 'loading'" class="goal-skeleton h-[14px] w-[30px] rounded-ctxa-xs" aria-hidden="true" />
    </view>
    <view v-if="status === 'failed'" role="alert">
      <text class="block text-[24px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="1">
        暂时无法开始设置
      </text>
      <text class="mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
        网络恢复后重新载入即可，已选的回答会保留。
      </text>
      <view class="mt-ctxa-6">
        <CtxaButton @click="emit('retry')">
          重新载入
        </CtxaButton>
      </view>
    </view>
    <template v-else>
      <view :key="step" class="goal-question">
        <text v-if="known" class="block text-[24px] text-ctxa-ink font-700 leading-[1.4]" :class="{ 'goal-arrive': arrived }" role="heading" aria-level="1">
          {{ question.title }}
        </text>
        <view v-else class="min-h-[34px] flex items-center" aria-hidden="true">
          <view class="goal-skeleton h-[24px] w-[78%] rounded-ctxa-xs" />
        </view>
        <text v-if="known" class="mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-[1.6]" :class="{ 'goal-arrive': arrived }">
          {{ step === 0 ? '按平时的安排选择就好。' : '从适合自己的练习量开始。' }}
        </text>
        <view v-else class="mt-ctxa-3 min-h-[26px] flex items-center" aria-hidden="true">
          <view class="goal-skeleton h-[16px] w-[46%] rounded-ctxa-xs" />
        </view>
        <view class="my-ctxa-6 flex flex-col gap-ctxa-3" :role="known ? 'radiogroup' : undefined" :aria-label="known ? question.title : undefined" :aria-hidden="known ? undefined : 'true'">
          <view
            v-for="(option, index) in question.options" :key="option.value"
            class="goal-option goal-choice min-h-[64px] flex items-center gap-ctxa-3 border rounded-ctxa-md border-solid bg-ctxa-surface px-ctxa-4 py-ctxa-3"
            :class="known && answers[question.key] === option.value ? 'border-ctxa-accent text-ctxa-accent-strong' : 'border-ctxa-line text-ctxa-ink'"
            :role="known ? 'radio' : undefined" :tabindex="known ? 0 : -1" :aria-checked="known ? (answers[question.key] === option.value ? 'true' : 'false') : undefined" :aria-disabled="saving ? 'true' : undefined"
            @tap="choose(option.value)"
          >
            <text v-if="known" class="flex-1 text-[16px] leading-[1.5]" :class="{ 'goal-arrive': arrived }">
              {{ option.text }}
            </text>
            <view v-else class="min-h-[24px] flex flex-1 items-center">
              <view class="goal-skeleton h-[16px] rounded-ctxa-xs" :style="{ width: placeholderWidths[index] }" />
            </view>
            <view class="h-[22px] w-[22px] flex flex-none items-center justify-center border rounded-ctxa-round border-solid" :class="known && answers[question.key] === option.value ? 'border-ctxa-accent bg-ctxa-accent text-ctxa-canvas' : 'border-ctxa-line'">
              <view v-if="known && answers[question.key] === option.value" class="i-hugeicons-tick-02 h-[16px] w-[16px]" aria-hidden="true" />
            </view>
          </view>
        </view>
      </view>
      <text v-if="known" class="mb-ctxa-4 text-[14px] text-ctxa-ink-secondary leading-[1.6]" :class="{ 'goal-arrive': arrived }">
        根据回答为你设置每日目标，之后可以调整或关闭。
      </text>
      <view v-else class="mb-ctxa-4 min-h-[22px] flex items-center" aria-hidden="true">
        <view class="goal-skeleton h-[14px] w-[86%] rounded-ctxa-xs" />
      </view>
      <text v-if="known && error" class="mb-ctxa-3 text-[14px] text-ctxa-negative leading-[1.5]" role="alert">
        {{ error }}
      </text>
      <!-- The next step is known before the plan arrives; the button only waits to be enabled. -->
      <CtxaButton :loading="saving" :disabled="!known || saving || !answers[question.key]" @click="next">
        {{ step === 0 ? '继续' : '设置我的目标' }}
      </CtxaButton>
      <view v-if="known && step === 1" class="goal-option mt-ctxa-2 min-h-[44px] flex items-center justify-center text-[16px] text-ctxa-ink-secondary" role="button" tabindex="0" :aria-disabled="saving ? 'true' : undefined" @tap="!saving && (step = 0)">
        上一题
      </view>
    </template>
  </view>
</template>

<style scoped>
.goal-option { transition: border-color 160ms var(--ctxa-ease); }
.goal-choice { transition: transform 160ms var(--ctxa-ease), border-color 160ms var(--ctxa-ease); }
.goal-choice:active { transform: scale(0.97); }
.goal-option:focus-visible { outline: 3px solid var(--ctxa-focus); outline-offset: 2px; }
.goal-question { animation: goal-question-enter 220ms var(--ctxa-ease); }
.goal-skeleton { background: var(--ctxa-surface-strong); }
.goal-bar { transition: background-color 200ms var(--ctxa-ease); }
/* Arriving copy fades in where its placeholder stood; nothing else re-enters. */
.goal-arrive { animation: goal-arrive 200ms var(--ctxa-ease) both; }
@keyframes goal-question-enter { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes goal-arrive { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .goal-option, .goal-bar { transition: none; } .goal-choice:active { transform: none; } .goal-question, .goal-arrive { animation: none; } }
</style>
