<script setup lang="ts">
import type { ResumeEntry, ResumeSection } from '@/domain/resume'
import { computed } from 'vue'
import { resumeEntryTime } from '@/domain/resume'
import { usePreferenceStore } from '@/stores/preferences'

// WeChat wraps a component in a host node with no size; the drawer positions itself on the page.
defineOptions({ options: { virtualHost: true } })

const props = defineProps<{
  open: boolean
  /** Height from the page: below the home's hint line, or a fixed share of the practice page. */
  height: number
  sections: ResumeSection[]
  loading: boolean
  failed: boolean
  now: Date
  /** The group being answered on the practice page: pinned on top, tapping it returns to it. */
  current?: ResumeEntry | null
  /** The practice page dims and blurs what the drawer covers; the home stays live without it. */
  scrim?: boolean
}>()

const emit = defineEmits<{
  select: [entry: ResumeEntry]
  retry: []
  close: []
}>()

type Item
  = | { kind: 'current', key: string, entry: ResumeEntry }
    | { kind: 'section', key: string, title: string }
    | { kind: 'entry', key: string, entry: ResumeEntry }

const preferences = usePreferenceStore()
const themeClass = computed(() => `ctxa-theme-${preferences.resolvedTheme.value}`)
const others = computed(() => props.sections.reduce((sum, section) => sum + section.entries.length, 0))
const total = computed(() => others.value + (props.current ? 1 : 0))
// One flat list so the pinned row, section titles and rows share a single template.
const items = computed<Item[]>(() => [
  ...(props.current ? [{ kind: 'current' as const, key: `current-${props.current.word}`, entry: props.current }] : []),
  ...props.sections.flatMap(section => [
    { kind: 'section' as const, key: `section-${section.id}`, title: section.title },
    ...section.entries.map(entry => ({ kind: 'entry' as const, key: `${entry.word}-${entry.lastActivityAt}`, entry })),
  ]),
])

function ringStyle(entry: ResumeEntry) {
  const done = Math.round((entry.handled / Math.max(1, entry.total)) * 360)
  return { background: `conic-gradient(var(--ctxa-accent) ${done}deg, var(--ctxa-surface-muted) 0deg)` }
}

function rowLabel(item: Item) {
  if (item.kind === 'section')
    return ''
  const { entry } = item
  const progress = `已答 ${entry.handled} / ${entry.total} 题`
  if (entry.locked)
    return `${entry.word}，需要词本权益，${progress}`
  return item.kind === 'current'
    ? `回到正在答的 ${entry.word}，${progress}`
    : `继续${entry.purpose === 'review' ? '复习' : '练习'} ${entry.word}，${progress}`
}

function onRow(item: Item) {
  if (item.kind === 'current')
    emit('close')
  else if (item.kind === 'entry')
    emit('select', item.entry)
}
</script>

<template>
  <view
    v-if="scrim"
    class="ctxa-progress-drawer__scrim fixed bottom-0 left-0 right-0 top-0 z-29 bg-ctxa-scrim"
    :class="{ 'ctxa-progress-drawer__scrim--open': open }"
    style="-webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px);"
    aria-hidden="true"
    @tap="emit('close')"
  />
  <view
    class="ctxa-progress-drawer fixed bottom-0 left-0 right-0 z-30 flex flex-col rounded-t-[26px] bg-ctxa-surface px-[16px] pt-[18px]"
    :class="[themeClass, { 'ctxa-progress-drawer--open': open }]"
    :style="{ height: `${height}px` }"
    role="region"
    aria-label="练习中的单词"
    :aria-hidden="!open"
  >
    <view class="flex flex-none items-baseline justify-between px-[4px] pb-[6px]">
      <text class="text-[17px] text-ctxa-ink font-700">
        练习中
      </text>
      <text v-if="total" class="text-[12.5px] text-ctxa-ink-tertiary">
        {{ total }} 个单词 · 点一个{{ current ? '切换' : '接着答' }}
      </text>
    </view>
    <scroll-view class="ctxa-progress-drawer__list min-h-0 flex-1" scroll-y enhanced :show-scrollbar="false">
      <view
        v-for="item in items"
        :key="item.key"
        :class="item.kind === 'section' ? '' : ['ctxa-progress-drawer__row min-h-[56px] flex items-center gap-[12px] rounded-[14px] px-[10px] py-[6px]', { 'mt-[4px] bg-[var(--ctxa-surface-accent)]': item.kind === 'current' }]"
        :hover-class="item.kind === 'entry' ? 'ctxa-progress-drawer__row--pressed' : 'none'"
        :role="item.kind === 'section' ? undefined : 'button'"
        :aria-label="rowLabel(item) || undefined"
        @tap="onRow(item)"
      >
        <text v-if="item.kind === 'section'" class="mx-[4px] mb-[4px] mt-[12px] block text-[12px] text-ctxa-ink-tertiary font-700">
          {{ item.title }}
        </text>
        <template v-else>
          <!-- Progress ring; the numbers beside it carry the same fact where conic gradients are missing. -->
          <view class="ctxa-progress-drawer__ring h-[36px] w-[36px] flex flex-none items-center justify-center rounded-full" :style="ringStyle(item.entry)" aria-hidden="true">
            <view class="h-[29px] w-[29px] rounded-full" :class="item.kind === 'current' ? 'bg-[var(--ctxa-surface-accent)]' : 'bg-ctxa-surface'" />
          </view>
          <view class="min-w-0 flex flex-1 flex-col gap-[1px]">
            <view class="min-w-0 flex items-center gap-[6px]">
              <text class="ctxa-type-word overflow-hidden text-ellipsis whitespace-nowrap text-[17px] text-ctxa-ink">
                {{ item.entry.word }}
              </text>
              <view v-if="item.entry.locked" class="i-ph-lock-simple h-[14px] w-[14px] flex-none text-ctxa-accent" aria-hidden="true" />
              <text v-if="item.kind === 'current'" class="flex-none rounded-[6px] bg-ctxa-action px-[6px] py-[1px] text-[11px] text-ctxa-on-action font-700">
                正在答
              </text>
              <text v-if="item.entry.purpose === 'review'" class="flex-none rounded-[6px] bg-ctxa-surface-muted px-[6px] py-[1px] text-[11px] text-ctxa-ink-secondary font-700">
                复习
              </text>
            </view>
            <text class="text-[12.5px] text-ctxa-ink-secondary">
              已答 {{ item.entry.handled }}/{{ item.entry.total }} 题 · {{ item.kind === 'current' ? '进行中' : resumeEntryTime(item.entry, now) }}
            </text>
          </view>
          <!-- The whole row opens the group; the arrow only says so. -->
          <view v-if="item.kind === 'entry'" class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
        </template>
      </view>
      <view v-if="loading && !others" role="status" aria-busy="true" aria-label="正在读取练习进度">
        <view v-for="row in 2" :key="row" class="min-h-[56px] flex items-center gap-[12px] px-[10px] py-[6px]" aria-hidden="true">
          <view class="h-[36px] w-[36px] flex-none rounded-full bg-ctxa-surface-muted" />
          <view class="flex flex-1 flex-col gap-[8px]">
            <view class="h-[15px] w-[38%] rounded-ctxa-xs bg-ctxa-surface-strong" />
            <view class="h-[11px] w-[56%] rounded-ctxa-xs bg-ctxa-surface-strong" />
          </view>
        </view>
      </view>
      <view v-else-if="failed && !others" class="flex items-center gap-[12px] px-[4px] py-[12px]">
        <text class="text-[14px] text-ctxa-ink-secondary">
          练习进度暂时未能读取
        </text>
        <view class="min-h-[44px] flex items-center text-[14px] text-ctxa-accent-strong font-700" role="button" @tap="emit('retry')">
          重试
        </view>
      </view>
      <view v-else-if="!others" class="px-[4px] py-[16px] text-[14px] text-ctxa-ink-secondary leading-[1.6]">
        {{ current ? '没有其他做到一半的练习。' : '现在没有做到一半的练习。点开一张单词卡，就能开始新的语境练习。' }}
      </view>
      <!-- The list runs under the floating dock, whose progressive blur fades it; this keeps the last row reachable above it. -->
      <view class="ctxa-progress-drawer__foot h-[calc(98px+env(safe-area-inset-bottom))]" aria-hidden="true" />
    </scroll-view>
  </view>
</template>

<style scoped>
.ctxa-progress-drawer {
  box-shadow: 0 -14px 40px rgba(8, 10, 8, 0.18);
  transform: translate3d(0, 105%, 0);
  /* CtxaBottomSheet's motion without its scrim: 220ms ease-in fall, 320ms rise on --ctxa-ease. */
  transition: transform 220ms cubic-bezier(0.4, 0, 1, 1), height 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.ctxa-progress-drawer--open {
  transform: translate3d(0, 0, 0);
  transition: transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1), height 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.ctxa-progress-drawer__scrim {
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms cubic-bezier(0.4, 0, 1, 1);
}

.ctxa-progress-drawer__scrim--open {
  opacity: 1;
  pointer-events: auto;
  transition: opacity 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

/* scoped: hover-class names a class that WeChat applies only while the row is pressed. */
.ctxa-progress-drawer__row--pressed {
  background: var(--ctxa-surface-muted);
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-progress-drawer,
  .ctxa-progress-drawer__scrim {
    transition: none;
  }
}
</style>
