<script setup lang="ts">
import type { RelatedVocabularyItem } from '@/domain/related-vocabulary'
import { computed } from 'vue'
import { groupRelatedVocabulary, splitRelatedTerm } from '@/domain/related-vocabulary'

const props = defineProps<{
  open: boolean
  word: string
  items: readonly RelatedVocabularyItem[]
}>()

const emit = defineEmits<{
  close: []
}>()

const groups = computed(() => groupRelatedVocabulary(props.items).map(group => ({
  ...group,
  items: group.items.map(item => ({ ...item, parts: splitRelatedTerm(item, props.word) })),
})))
</script>

<template>
  <CtxaBottomSheet :open="open" title="关联词" :subtitle="`${word} · ${items.length} 个`" @close="emit('close')">
    <view class="flex flex-col gap-[20px] pb-ctxa-2 pt-ctxa-2">
      <view v-for="group in groups" :key="group.relation" role="group" :aria-label="`${group.label} ${group.items.length} 个`">
        <view class="mb-[8px] ml-[2px] flex items-baseline gap-[6px]">
          <text class="text-[13px] text-ctxa-accent-strong font-700 leading-[1.4]">
            {{ group.label }}
          </text>
          <text class="text-[13px] text-ctxa-ink-tertiary font-500 leading-[1.4]">
            {{ group.items.length }}
          </text>
        </view>
        <view class="overflow-hidden rounded-ctxa-md bg-ctxa-surface-muted">
          <view
            v-for="(item, index) in group.items"
            :key="`${item.term}-${index}`"
            class="px-ctxa-4 pb-[13px] pt-[12px]"
            :class="{ 'border-0 border-t border-ctxa-line border-solid': index > 0 }"
          >
            <text class="ctxa-type-word block break-words text-[17px] text-ctxa-ink font-700 leading-[1.35]" lang="en">
              <text>{{ item.parts.before }}</text><text v-if="item.parts.base" class="text-ctxa-ink-tertiary font-500">
                {{ item.parts.base }}
              </text><text>{{ item.parts.after }}</text>
            </text>
            <text v-if="item.noteZh" class="mt-[3px] block text-[14px] text-ctxa-ink-secondary leading-[1.55]">
              {{ item.noteZh }}
            </text>
          </view>
        </view>
      </view>
    </view>
  </CtxaBottomSheet>
</template>
