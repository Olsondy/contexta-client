<script setup lang="ts">
import type { LearningGrowthSummary, OverallLearningActivitySummary } from '@/data/learning'
import type { PracticeSummary } from '@/domain/practice-summary'
import { describeWeekQuestions } from '@/domain/learning-activity'

// 练习积累 (ADR 0028): the all-wordbook accumulation, opened from 我的. Display only — no actions.
// Top to bottom: the streak as the hero, the last seven days and four records. Unknown values
// show "—", never 0.

const props = defineProps<{
  open: boolean
  growth: LearningGrowthSummary | null
  summary: PracticeSummary | null
  activity: OverallLearningActivitySummary | null
  /** Wordbooks the Server counts as fully completed; null while unknown. */
  completedWordbooks: number | null
  /** Shown in place of the chart when the last seven days could not be loaded. */
  activityError?: string
  loading?: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

// 完整学完 (distinct words across the account) and 已完成词本 come only from the Server (Server ADR
// 0058); unknown values read "—". Per-wordbook counts are never added up here.
const facts = computed(() => {
  const summary = props.summary
  return [
    { label: '最长连续', value: summary ? `${summary.longestStreak} 天` : '—' },
    { label: '累计练习', value: summary ? `${summary.totalDays} 天` : '—' },
    { label: '完整学完', value: summary && summary.learnedWords !== null ? `${summary.learnedWords} 词` : '—' },
    { label: '已完成词本', value: typeof props.completedWordbooks === 'number' ? `${props.completedWordbooks} 本` : '—' },
  ]
})
// Questions per day, exactly as the Server reports them; without them there is no chart.
const weekQuestions = computed(() => props.activity
  ? describeWeekQuestions(
      props.activity.days,
      new Date(`${props.activity.to}T12:00:00`),
      props.growth?.daily.goalQuestionCount ?? null,
    )
  : null)
</script>

<template>
  <CtxaDialog
    :open="open"
    title="练习积累，全部词本"
    heading="练习积累"
    subheading="全部词本"
    @close="emit('close')"
  >
    <view class="flex flex-col gap-ctxa-4">
      <view
        class="flex flex-col gap-ctxa-1"
        role="text"
        :aria-label="summary ? `连续练习 ${summary.streakDays} 天，${summary.streakStatus}` : '连续练习天数暂不可用'"
      >
        <view class="flex items-baseline gap-ctxa-2" aria-hidden="true">
          <text class="text-[48px] text-ctxa-ink font-700 leading-none tracking-[-0.03em] tabular-nums">
            {{ summary ? summary.streakDays : '—' }}
          </text>
          <text class="text-[15px] text-ctxa-ink font-700">
            天连续练习
          </text>
        </view>
        <text
          v-if="summary"
          class="text-[13px]"
          :class="summary.streakCountedToday ? 'text-ctxa-accent-strong font-700' : 'text-ctxa-ink-secondary'"
          aria-hidden="true"
        >
          {{ summary.streakStatus }}
        </text>
      </view>

      <view>
        <template v-if="weekQuestions">
          <view class="mb-[10px] flex items-baseline justify-between gap-ctxa-3">
            <text class="flex-none text-[14px] text-ctxa-ink font-700">
              近 7 天答题
            </text>
            <text class="text-right text-[12px] text-ctxa-ink-tertiary tabular-nums">
              共 {{ weekQuestions.total }} 题<template v-if="weekQuestions.goalLineHeight !== null || weekQuestions.reachedDays > 0">
                · 达标 {{ weekQuestions.reachedDays }} 天
              </template>
            </text>
          </view>
          <view role="img" :aria-label="weekQuestions.label">
            <view class="relative h-[88px] flex items-end gap-ctxa-2" aria-hidden="true">
              <!-- Read-only line for today's goal; past days keep the Server's own verdict. -->
              <view
                v-if="weekQuestions.goalLineHeight !== null"
                class="practice-week__goal absolute left-0 right-0"
                :style="{ bottom: `${weekQuestions.goalLineHeight}px` }"
              />
              <view
                v-for="(bar, index) in weekQuestions.bars"
                :key="bar.key"
                class="relative h-full flex flex-1 items-end"
                :style="{ '--practice-week-index': String(index) }"
              >
                <view
                  class="practice-week__bar w-full"
                  :class="bar.reached ? 'bg-ctxa-accent' : 'bg-ctxa-line-strong'"
                  :style="{ height: `${bar.height}px` }"
                />
                <!-- The count sits on a surface patch so it stays readable where the goal line crosses. -->
                <view
                  class="practice-week__count absolute left-0 right-0 flex justify-center"
                  :style="{ bottom: `${bar.height + 4}px` }"
                >
                  <view
                    class="flex items-center gap-[1px] rounded-[4px] bg-ctxa-surface px-[2px] text-[11px] leading-[14px] tabular-nums"
                    :class="bar.reached ? 'text-ctxa-accent-strong font-700' : bar.count > 0 ? 'text-ctxa-ink-secondary' : 'text-ctxa-ink-tertiary'"
                  >
                    <view v-if="bar.reached" class="i-hugeicons-tick-02 h-[10px] w-[10px]" />
                    <text>{{ bar.count }}</text>
                  </view>
                </view>
              </view>
            </view>
            <view class="mt-[6px] flex gap-ctxa-2" aria-hidden="true">
              <text
                v-for="bar in weekQuestions.bars"
                :key="bar.key"
                class="flex-1 text-center text-[11px]"
                :class="bar.isToday ? 'text-ctxa-ink font-700' : 'text-ctxa-ink-tertiary'"
              >
                {{ bar.label }}
              </text>
            </view>
          </view>
        </template>
        <template v-else>
          <text class="mb-[10px] block text-[14px] text-ctxa-ink font-700">
            近 7 天答题
          </text>
          <view v-if="loading" role="status" aria-busy="true" aria-label="近 7 天答题加载中">
            <view class="h-[88px] flex items-end gap-ctxa-2" aria-hidden="true">
              <view v-for="day in 7" :key="day" class="h-[32px] flex-1 rounded-ctxa-xs bg-ctxa-surface-strong" />
            </view>
            <view class="mt-[6px] h-[15px]" aria-hidden="true" />
          </view>
          <text v-else class="text-[13px] text-ctxa-ink-tertiary leading-[1.5]">
            {{ activityError || '—' }}
          </text>
        </template>
      </view>

      <view class="grid grid-cols-2 gap-ctxa-2" role="group" aria-label="练习记录">
        <view
          v-for="fact in facts"
          :key="fact.label"
          class="min-w-0 flex flex-col gap-[3px] rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-3 py-[10px]"
          role="text"
          :aria-label="`${fact.label} ${fact.value}`"
        >
          <text class="text-[12px] text-ctxa-ink-tertiary" aria-hidden="true">
            {{ fact.label }}
          </text>
          <text class="text-[17px] text-ctxa-ink font-700 leading-[1.35] tabular-nums" aria-hidden="true">
            {{ fact.value }}
          </text>
        </view>
      </view>
    </view>
  </CtxaDialog>
</template>

<style scoped>
/* Each bar fills from the baseline to its share; bars start 60ms apart (about four frames) and the
   last one settles one second after the first starts. */
.practice-week__bar {
  border-radius: 6px 6px 3px 3px;
  transform-origin: 50% 100%;
  animation: practice-week-fill 640ms var(--ctxa-ease) calc(var(--practice-week-index) * 60ms) both;
}

/* The count appears as its bar arrives. */
.practice-week__count {
  animation: practice-week-count 200ms ease-out calc(var(--practice-week-index) * 60ms + 420ms) both;
}

@keyframes practice-week-fill {
  from {
    transform: scaleY(0);
  }

  to {
    transform: none;
  }
}

@keyframes practice-week-count {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .practice-week__bar,
  .practice-week__count {
    animation: none;
  }
}

.practice-week__goal {
  height: 0;
  border-top: 1.5px dashed var(--ctxa-ink-tertiary);
  pointer-events: none;
}
</style>
