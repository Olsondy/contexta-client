<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  canSaveDailyGoalDraft,
  DAILY_GOAL_PRESETS,
  parseDailyGoalInput,
  previewDailyGoalDraft,
} from '@/domain/daily-goal'
import CtxaBottomSheet from './BottomSheet.vue'
import CtxaButton from './Button.vue'
import CtxaGoalRing from './GoalRing.vue'

// The one place to set, change or close today's goal. Choosing a preset or typing a custom count
// previews the ring at once; nothing is sent until the goal is saved. The page saves through the
// learning facade and keeps the drawer open on failure, so the draft survives a retry.

const props = defineProps<{
  open: boolean
  /** Questions handled today, as the Server reported. */
  handled: number
  /** The saved goal; null when none is set. */
  goal: number | null
  saving?: boolean
  /** Save failure to show under the choices. */
  error?: string
}>()

const emit = defineEmits<{
  close: []
  save: [goal: number | null]
}>()

const draft = ref<number | null>(null)
// What the ring falls back to when the custom field is cleared: the last preset, else the saved goal.
const presetDraft = ref<number | null>(null)
const customText = ref('')
const inputError = ref('')
// A save failure stays up until the learner changes the choice.
const saveErrorVisible = ref(false)

const preview = computed(() => previewDailyGoalDraft(props.handled, draft.value))
const canSave = computed(() => !inputError.value && canSaveDailyGoalDraft(draft.value, props.goal))
const visibleError = computed(() => inputError.value || (saveErrorVisible.value ? props.error ?? '' : ''))
const statusLabel = computed(() => draft.value === null
  ? `今日已练 ${props.handled} 题。${preview.value.status}`
  : `今日已练 ${props.handled} 题，目标 ${draft.value} 题。${preview.value.status}`)

watch(() => props.error, (error) => {
  saveErrorVisible.value = Boolean(error)
})

watch(() => props.open, (open) => {
  if (!open)
    return
  draft.value = props.goal
  presetDraft.value = props.goal
  saveErrorVisible.value = false
  customText.value = props.goal !== null && !(DAILY_GOAL_PRESETS as readonly number[]).includes(props.goal)
    ? String(props.goal)
    : ''
  inputError.value = ''
}, { immediate: true })

function isPresetSelected(value: number) {
  return draft.value === value && customText.value === ''
}

function choosePreset(value: number) {
  if (props.saving)
    return
  draft.value = value
  presetDraft.value = value
  customText.value = ''
  inputError.value = ''
  saveErrorVisible.value = false
}

function handleCustomInput(event: { detail: { value: string } }) {
  customText.value = event.detail.value
  saveErrorVisible.value = false
  const input = parseDailyGoalInput(customText.value)
  if ('value' in input) {
    draft.value = input.value
    inputError.value = ''
  }
  else if ('error' in input) {
    // Keep the ring on the last valid choice; saving waits for a valid number.
    inputError.value = input.error
  }
  else {
    draft.value = presetDraft.value
    inputError.value = ''
  }
}

function save() {
  if (canSave.value && !props.saving)
    emit('save', draft.value)
}

function clearGoal() {
  if (!props.saving)
    emit('save', null)
}
</script>

<template>
  <CtxaBottomSheet :open="open" title="每日目标" :drag-disabled="saving" @close="emit('close')">
    <view class="flex flex-col gap-ctxa-4 pt-ctxa-2">
      <view class="flex flex-col items-center gap-ctxa-3">
        <CtxaGoalRing :ratio="preview.ratio" :reached="preview.state === 'reached'" :size="168" :stroke="10">
          <text class="text-[44px] text-ctxa-ink font-700 leading-[1.05] tabular-nums">
            {{ handled }}
          </text>
          <text class="mt-ctxa-1 text-[14px] text-ctxa-ink-secondary leading-[1.4] tabular-nums">
            {{ draft === null ? '今日已练（题）' : `/ ${draft} 题` }}
          </text>
        </CtxaGoalRing>
        <view
          class="min-h-[22px] flex items-center justify-center gap-[6px] text-[15px] leading-[1.45]"
          :class="preview.state === 'reached' ? 'text-ctxa-accent-strong font-700' : 'text-ctxa-ink-secondary'"
          aria-live="polite"
          :aria-label="statusLabel"
        >
          <view v-if="preview.state === 'reached'" class="i-hugeicons-task-done-02 h-[16px] w-[16px] flex-none" aria-hidden="true" />
          <text>{{ preview.status }}</text>
        </view>
      </view>

      <view class="flex items-baseline justify-between gap-ctxa-3">
        <text class="text-[15px] text-ctxa-ink font-700 leading-[1.45]">
          每天目标
        </text>
        <text class="text-[12px] text-ctxa-ink-tertiary leading-[1.45]">
          新学和复习都计入，不分词本
        </text>
      </view>

      <view class="grid grid-cols-4 gap-ctxa-2" role="group" aria-label="常用每天题数">
        <view
          v-for="value in DAILY_GOAL_PRESETS"
          :key="value"
          class="ctxa-goal-preset box-border min-h-[52px] flex items-baseline justify-center gap-[2px] border-2 rounded-ctxa-sm border-solid pt-[14px] text-[19px] font-700 tabular-nums"
          :class="isPresetSelected(value)
            ? 'border-ctxa-accent bg-ctxa-surface-muted text-ctxa-accent-strong'
            : 'border-transparent bg-ctxa-surface-muted text-ctxa-ink'"
          role="button"
          tabindex="0"
          :aria-pressed="isPresetSelected(value) ? 'true' : 'false'"
          :aria-label="`每天 ${value} 题`"
          @tap="choosePreset(value)"
        >
          <text>{{ value }}</text>
          <text class="text-[12px] text-ctxa-ink-secondary font-400">
            题
          </text>
        </view>
      </view>

      <label class="box-border min-h-[48px] flex items-center gap-[10px] rounded-ctxa-sm bg-ctxa-surface-muted px-[14px] text-[15px] leading-[1.45]">
        <text class="text-ctxa-ink-secondary">自定义</text>
        <input
          class="min-w-0 flex-1 text-right text-[16px] text-ctxa-ink tabular-nums"
          type="number"
          :value="customText"
          :maxlength="3"
          :disabled="saving"
          placeholder="1–100"
          aria-label="自定义每天题数，1 到 100"
          @input="handleCustomInput"
        >
        <text class="text-ctxa-ink-secondary">题</text>
      </label>

      <text
        class="block min-h-[18px] text-[13px] text-ctxa-negative leading-[1.4] -mt-ctxa-2"
        :role="visibleError ? 'alert' : undefined"
      >
        {{ visibleError }}
      </text>

      <CtxaButton :loading="saving" :disabled="!canSave || saving" @click="save">
        {{ goal === null ? '设置目标' : '保存目标' }}
      </CtxaButton>

      <view
        v-if="goal !== null"
        class="ctxa-goal-clear min-h-[44px] flex items-center justify-center text-[14px] text-ctxa-ink-secondary font-700 -mt-ctxa-2"
        role="button"
        tabindex="0"
        :aria-disabled="saving ? 'true' : undefined"
        @tap="clearGoal"
      >
        关闭每日目标
      </view>
    </view>
  </CtxaBottomSheet>
</template>

<style scoped>
.ctxa-goal-preset,
.ctxa-goal-clear {
  cursor: pointer;
}

.ctxa-goal-preset {
  transition: transform 160ms var(--ctxa-ease), border-color 160ms var(--ctxa-ease), background-color 160ms var(--ctxa-ease);
}

.ctxa-goal-preset:active {
  transform: scale(0.96);
}

.ctxa-goal-clear:active {
  opacity: 0.72;
}

.ctxa-goal-preset:focus-visible,
.ctxa-goal-clear:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-goal-preset {
    transition: none;
  }

  .ctxa-goal-preset:active {
    transform: none;
  }
}
</style>
