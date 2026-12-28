<script setup lang="ts">
import type { GoalPlan, GoalTargets } from '@/domain/goal-plan'
import { validGoalTargets } from '@/domain/goal-plan'

const props = defineProps<{ open: boolean, plan: GoalPlan, saving: boolean, error: string }>()
const emit = defineEmits<{ close: [], save: [targets: GoalTargets, enabled: boolean] }>()
const fields = [{ key: 'questions', label: '答题数', unit: '题' }, { key: 'minutes', label: '练习时间', unit: '分钟' }, { key: 'words', label: '完成词数', unit: '词' }] as const
const values = ref({ questions: '', minutes: '', words: '' })
const enabled = ref(false)
watch(() => props.open, (open) => {
  if (!open)
    return
  enabled.value = props.plan.enabled
  for (const field of fields) values.value[field.key] = String(props.plan.targets?.[field.key] ?? '')
}, { immediate: true })
const targets = computed(() => ({ questions: Number(values.value.questions), minutes: Number(values.value.minutes), words: Number(values.value.words) }))
const valid = computed(() => Object.values(values.value).every(value => /^\d+$/.test(value)) && validGoalTargets(targets.value))
const changed = computed(() => enabled.value !== props.plan.enabled || fields.some(field => targets.value[field.key] !== props.plan.targets?.[field.key]))
</script>

<template>
  <CtxaBottomSheet :open="open" title="每日目标" :drag-disabled="saving" @close="!saving && emit('close')">
    <view class="flex flex-col gap-ctxa-4 pt-ctxa-2">
      <view class="overflow-hidden rounded-ctxa-md bg-ctxa-surface-muted">
        <view class="goal-field goal-setting h-[56px] flex items-center justify-between gap-ctxa-3 px-ctxa-4" role="switch" tabindex="0" :aria-checked="enabled ? 'true' : 'false'" :aria-disabled="saving ? 'true' : undefined" aria-label="启用目标" @tap="!saving && (enabled = !enabled)">
          <text class="text-[16px] text-ctxa-ink font-700">
            启用目标
          </text>
          <view class="flex items-center gap-ctxa-2">
            <text class="text-[14px] text-ctxa-ink-secondary">
              {{ enabled ? '已开启' : '已关闭' }}
            </text>
            <view class="goal-switch h-[28px] w-[48px] flex items-center rounded-ctxa-round px-[3px]" :class="enabled ? 'goal-switch--on bg-ctxa-accent' : 'bg-ctxa-surface-strong'">
              <view class="goal-switch__thumb h-[22px] w-[22px] rounded-ctxa-round bg-ctxa-surface" />
            </view>
          </view>
        </view>
        <view v-for="field in fields" :key="field.key" class="goal-field h-[56px] flex items-center gap-ctxa-3 px-ctxa-4">
          <text class="min-w-0 flex-1 text-[16px] text-ctxa-ink font-700">
            {{ field.label }}
          </text>
          <input class="goal-field__input h-[44px] w-[88px] flex-none rounded-ctxa-sm bg-ctxa-surface px-ctxa-3 text-right text-[18px] text-ctxa-ink tabular-nums" type="number" :value="values[field.key]" :disabled="saving || !enabled" :aria-label="`每日${field.label}`" @input="values[field.key] = $event.detail.value">
          <text class="w-[32px] flex-none text-[14px] text-ctxa-ink-secondary">
            {{ field.unit }}
          </text>
        </view>
      </view>
      <text v-if="!valid && enabled" class="text-[14px] text-ctxa-negative" role="alert">
        请填写整数：答题 1–100 题，时间 1–1440 分钟，完成 1–1000 词。
      </text>
      <text v-if="error" class="text-[14px] text-ctxa-negative" role="alert">
        {{ error }}
      </text>
      <CtxaButton :disabled="saving || !changed || (enabled && !valid)" :loading="saving" @click="emit('save', enabled ? targets : plan.targets!, enabled)">
        保存目标
      </CtxaButton>
    </view>
  </CtxaBottomSheet>
</template>

<style scoped>
.goal-setting:focus-visible { outline: 3px solid var(--ctxa-focus); outline-offset: -3px; }
.goal-field { box-sizing: border-box; border-bottom: 1px solid var(--ctxa-line); }
.goal-field:last-child { border-bottom: 0; }
.goal-field__input { box-sizing: border-box; line-height: normal; }
.goal-field__input:focus-visible { outline: 3px solid var(--ctxa-focus); outline-offset: -3px; }
.goal-switch { transition: background-color 180ms var(--ctxa-ease); }
.goal-switch__thumb { transition: transform 180ms var(--ctxa-ease); }
.goal-switch--on .goal-switch__thumb { transform: translateX(20px); }
@media (prefers-reduced-motion: reduce) { .goal-switch, .goal-switch__thumb { transition: none; } }
</style>
