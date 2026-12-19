<script setup lang="ts">
import type { QuestionReportFailure } from '@/composables/useQuestionReport'
import type { QuestionReportCategory } from '@/domain/question-report'
import { computed } from 'vue'
import { QUESTION_REPORT_CATEGORIES, QUESTION_REPORT_NOTE_MAX_LENGTH } from '@/domain/question-report'
import CtxaBottomSheet from './BottomSheet.vue'
import CtxaButton from './Button.vue'

// Client ADR 0035: report one practice question. The page owns the state through
// `useQuestionReport`; this sheet only renders it, so a failure keeps the draft for a retry.

const props = defineProps<{
  open: boolean
  /** "<word> · 第 N 题". */
  subtitle: string
  category: QuestionReportCategory | null
  note: string
  noteLength: number
  /** The "其他" category needs a note. */
  noteRequired: boolean
  submitting: boolean
  failure: QuestionReportFailure | null
  canSubmit: boolean
}>()

const emit = defineEmits<{
  close: []
  choose: [category: QuestionReportCategory]
  note: [value: string]
  submit: []
}>()

const failureText = computed(() => props.failure === 'limit'
  ? '今天反馈次数已达上限，明天再试'
  : props.failure === 'failed'
    ? '没有提交成功，请检查网络后重试'
    : '')
</script>

<template>
  <CtxaBottomSheet :open="open" title="反馈这道题" :subtitle="subtitle" :drag-disabled="submitting" @close="emit('close')">
    <view class="flex flex-col gap-ctxa-3 pt-ctxa-2">
      <text class="text-[15px] text-ctxa-ink font-700 leading-[1.45]">
        遇到了什么问题
      </text>
      <view class="grid grid-cols-2 gap-ctxa-2" role="radiogroup" aria-label="问题类型">
        <view
          v-for="item in QUESTION_REPORT_CATEGORIES"
          :key="item.id"
          class="ctxa-report-category box-border min-h-[52px] flex items-center gap-[10px] border-2 rounded-ctxa-sm border-solid px-ctxa-3 py-[10px] text-[15px] text-ctxa-ink leading-[1.4]"
          :class="category === item.id ? 'border-ctxa-accent bg-ctxa-surface-muted' : 'border-transparent bg-ctxa-surface-muted'"
          role="radio"
          tabindex="0"
          :aria-checked="category === item.id ? 'true' : 'false'"
          :aria-disabled="submitting ? 'true' : undefined"
          @tap="emit('choose', item.id)"
        >
          <view
            class="ctxa-report-radio box-border h-[18px] w-[18px] flex flex-none items-center justify-center border-[1.5px] rounded-ctxa-round border-solid"
            :class="category === item.id ? 'border-ctxa-accent' : 'border-ctxa-line-strong'"
            aria-hidden="true"
          >
            <view v-if="category === item.id" class="h-[8px] w-[8px] rounded-ctxa-round bg-ctxa-accent" />
          </view>
          <text class="min-w-0">
            {{ item.label }}
          </text>
        </view>
      </view>

      <view class="mt-ctxa-2 flex items-baseline gap-ctxa-2">
        <text class="text-[15px] text-ctxa-ink font-700 leading-[1.45]">
          补充说明
        </text>
        <text class="text-[12px] leading-[1.45]" :class="noteRequired ? 'text-ctxa-accent-strong' : 'text-ctxa-ink-tertiary'">
          {{ noteRequired ? '必填' : '选填' }}
        </text>
      </view>
      <view class="relative box-border rounded-ctxa-sm bg-ctxa-surface-muted px-[14px] pb-[30px] pt-[12px]">
        <textarea
          class="box-border h-[84px] w-full text-[16px] text-ctxa-ink leading-[1.5]"
          :value="note"
          :maxlength="QUESTION_REPORT_NOTE_MAX_LENGTH"
          :disabled="submitting"
          :show-confirm-bar="false"
          :disable-default-padding="true"
          :cursor-spacing="96"
          :placeholder="noteRequired ? '请说明遇到了什么问题' : '例如：B 选项也说得通'"
          :aria-label="`补充说明，${noteRequired ? '必填' : '选填'}，最多 200 字`"
          @input="emit('note', $event.detail.value)"
        />
        <text
          class="absolute bottom-[8px] right-[12px] text-[12px] leading-[1.4] tabular-nums"
          :class="noteLength > QUESTION_REPORT_NOTE_MAX_LENGTH - 20 ? 'text-ctxa-negative' : 'text-ctxa-ink-tertiary'"
          aria-hidden="true"
        >
          {{ noteLength }}/{{ QUESTION_REPORT_NOTE_MAX_LENGTH }}
        </text>
      </view>

      <text
        class="block min-h-[18px] text-[13px] text-ctxa-negative leading-[1.4]"
        :role="failureText ? 'alert' : undefined"
      >
        {{ failureText }}
      </text>

      <CtxaButton :loading="submitting" :disabled="!canSubmit" @click="emit('submit')">
        提交
      </CtxaButton>
    </view>
  </CtxaBottomSheet>
</template>

<style scoped>
.ctxa-report-category {
  cursor: pointer;
  transition: transform 160ms var(--ctxa-ease), border-color 160ms var(--ctxa-ease);
}

.ctxa-report-category:active {
  transform: scale(0.985);
}

.ctxa-report-category:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-report-category {
    transition: none;
  }

  .ctxa-report-category:active {
    transform: none;
  }
}
</style>
