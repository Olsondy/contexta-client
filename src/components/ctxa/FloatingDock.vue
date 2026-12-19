<script setup lang="ts">
import type { PrimaryNavId } from '@/types/navigation'
import { onHide } from '@dcloudio/uni-app'
import { useDockVisibility } from '@/composables/useNativeTabBar'
import navigation from '@/config/navigation'
import { usePreferenceStore } from '@/stores/preferences'

defineOptions({ options: { styleIsolation: 'apply-shared' } })

const props = withDefaults(defineProps<{
  active?: PrimaryNavId
  session?: boolean
  previousDisabled?: boolean
  busy?: boolean
  secondaryLabel?: string
  showingExplanation?: boolean
  nextLabel?: string
  resumable?: boolean
  /** The word card is still loading: hold the shortcut slot without letting it act. */
  resumePending?: boolean
  resumeLabel?: string
  /** Practice page (Client ADR 0042): the progress drawer is open; the centre shows close. */
  progressOpen?: boolean
  /** Unfinished groups of the wordbook, shown as the badge on the centre button. */
  progressCount?: number
  /** Practice page (Client ADR 0044 §2): the current word is bookmarked. */
  saved?: boolean
  bookmarkBusy?: boolean
}>(), {
  active: 'learn',
  secondaryLabel: '查看答案',
  nextLabel: '下一道题',
  resumeLabel: '继续练习',
})
const emit = defineEmits<{
  navigate: [id: PrimaryNavId]
  resume: []
  progress: []
  previous: []
  secondary: []
  next: []
  bookmark: []
}>()
const preferences = usePreferenceStore()
// Avoid `!hidden`: the mini-program UnoCSS transformer treats it as a utility class.
const dockHidden = useDockVisibility()
const menuOpen = ref(false)
const mode = computed(() => props.session && !menuOpen.value ? 'actions' : 'navigation')
const outgoing = ref<'actions' | 'navigation' | null>(null)
const entering = ref(false)
const motionId = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
const layers = computed(() => [
  ...(outgoing.value ? [{ mode: outgoing.value, key: `outgoing-${motionId.value}`, exit: true }] : []),
  { mode: mode.value, key: `current-${mode.value}-${motionId.value}`, exit: false },
])
const selected = computed(() => Math.max(0, navigation.findIndex(item => item.id === props.active)))
const hasShortcut = computed(() => props.session || props.resumable || props.resumePending)
const shortcutWaiting = computed(() => !props.session && !props.resumable)
// Pops once when the word becomes saved, not every time the action layer is rebuilt.
const bookmarkPopping = ref(false)
let bookmarkPopTimer: ReturnType<typeof setTimeout> | undefined
watch(() => props.saved, (saved, previous) => {
  clearTimeout(bookmarkPopTimer)
  bookmarkPopping.value = Boolean(saved && previous === false)
  if (bookmarkPopping.value)
    bookmarkPopTimer = setTimeout(() => bookmarkPopping.value = false, 400)
})
onUnmounted(() => clearTimeout(bookmarkPopTimer))
// Client ADR 0044 §2: menu, previous, middle, next, then the bookmark, which always shows its state.
const actions = computed(() => [
  { id: 'navigation', label: '切换导航', icon: 'i-hugeicons-arrow-turn-backward', disabled: props.busy },
  { id: 'previous', label: '上一题', icon: 'i-hugeicons-previous', disabled: props.previousDisabled || props.busy },
  { id: 'secondary', label: props.secondaryLabel, icon: props.showingExplanation ? 'i-hugeicons-task-01' : 'i-hugeicons-book-open-01', disabled: props.busy },
  { id: 'next', label: props.nextLabel, icon: 'i-hugeicons-next', disabled: props.busy },
  { id: 'bookmark', label: props.saved ? '取消收藏' : '收藏单词', icon: props.saved ? 'i-ph-heart-fill' : 'i-ph-heart', disabled: props.bookmarkBusy, pressed: props.saved },
])

function stopMotion() {
  clearTimeout(timer)
  outgoing.value = null
  entering.value = false
}
watch(mode, (_, previous) => {
  stopMotion()
  if (dockHidden.value)
    return
  motionId.value++
  outgoing.value = previous
  entering.value = true
  timer = setTimeout(stopMotion, 540)
}, { flush: 'sync' })
watch(dockHidden, stopMotion)
onHide(stopMotion)
onUnmounted(stopMotion)

function activateAction(id: string) {
  const action = actions.value.find(item => item.id === id)
  if (!action || action.disabled)
    return
  switch (id) {
    case 'navigation':
      menuOpen.value = true
      break
    case 'previous':
      emit('previous')
      break
    case 'secondary':
      emit('secondary')
      break
    case 'next':
      emit('next')
      break
    case 'bookmark':
      emit('bookmark')
      break
  }
}
function resume() {
  // While pending the tap still reaches the page, which only explains the wait.
  if (props.busy || (shortcutWaiting.value && !props.resumePending))
    return
  // On the practice page the centre opens the progress drawer in place (Client ADR 0042).
  if (props.session)
    emit('progress')
  else
    emit('resume')
}

/** Back to the answer bar: closing the drawer, or tapping the question while the menu is up. */
function closeMenu() {
  menuOpen.value = false
}
// Closing the progress drawer returns to answering.
watch(() => props.progressOpen, (open, wasOpen) => {
  if (wasOpen && !open)
    closeMenu()
})
defineExpose({ closeMenu })
</script>

<template>
  <view v-if="!dockHidden" class="ctxa-dock-position pointer-events-none fixed bottom-[calc(8px+env(safe-area-inset-bottom))] left-0 right-0 z-40 mx-auto box-border h-[64px] max-w-[440px] px-[12px]">
    <view class="ctxa-dock-backdrop pointer-events-none absolute bottom-[calc(-8px_-_env(safe-area-inset-bottom))] left-0 right-0 z-0 h-[calc(var(--ctxa-primary-nav-fade-height)_+_env(safe-area-inset-bottom))]" aria-hidden="true">
      <view v-for="layer in 4" :key="layer" class="ctxa-dock-backdrop__blur absolute bottom-0 left-0 right-0 top-0" :class="`ctxa-dock-backdrop__blur--${layer}`" />
      <view class="ctxa-dock-backdrop__tint [background:linear-gradient(180deg,transparent_0%,var(--ctxa-header-surface)_55%)] absolute bottom-0 left-0 right-0 top-0" />
    </view>
    <view
      v-for="layer in layers" :key="layer.key"
      class="ctxa-dock-shell absolute left-[12px] right-[12px] top-0 z-1 box-border h-[64px] flex items-center gap-[12px] rounded-[22px] bg-ctxa-surface p-[8px] shadow-[var(--ctxa-shadow-primary-nav)]"
      :class="{ 'ctxa-dock-exit pointer-events-none': layer.exit, 'pointer-events-auto': !layer.exit, 'ctxa-dock-enter': !layer.exit && entering }"
      :aria-hidden="layer.exit ? true : undefined"
      :role="layer.exit ? undefined : 'navigation'"
      :aria-label="layer.mode === 'actions' ? '答题操作' : '一级导航'"
    >
      <image v-if="layer.mode === 'navigation' && hasShortcut" class="pointer-events-none absolute left-1/2 top-[-14px] z-0 ml-[-56px] h-[15px] w-[112px]" :src="`/static/tabbar/dock-crest-${preferences.resolvedTheme.value}.png`" mode="scaleToFill" aria-hidden="true" />
      <view v-if="layer.mode === 'navigation'" class="relative z-1 h-[48px] min-w-0 flex flex-1">
        <view
          v-for="(item, index) in navigation" :key="item.id"
          class="ctxa-dock-control relative z-1 h-[48px] min-w-[44px] flex flex-1 items-center justify-center rounded-[12px]"
          :style="hasShortcut ? { flex: '0 0 20%', marginLeft: index === 2 ? '20%' : undefined } : undefined"
          role="button" :tabindex="layer.exit ? -1 : 0" :aria-label="item.label"
          :aria-current="item.id === props.active ? 'page' : undefined"
          @tap="!layer.exit && !props.busy && emit('navigate', item.id as PrimaryNavId)"
        >
          <image class="h-[23px] w-[23px]" :class="{ 'ctxa-dock-pop': index === selected }" :src="`/static/tabbar/${item.icon}${item.id === props.active ? '-fill' : ''}-${preferences.resolvedTheme.value}.png`" mode="aspectFit" aria-hidden="true" />
          <!-- Same selection cue as the native bar: solid icon, a pop and a dot, no sliding highlight. -->
          <view class="ctxa-dock-dot absolute bottom-[3px] left-1/2 ml-[-2px] h-[4px] w-[4px] rounded-full bg-[var(--ctxa-primary-nav-active)]" :class="{ 'ctxa-dock-dot--on': index === selected }" aria-hidden="true" />
        </view>
      </view>
      <view v-else class="h-[48px] min-w-0 flex flex-1">
        <view
          v-for="action in actions" :key="action.id"
          class="ctxa-dock-control h-[48px] min-w-[44px] flex flex-1 items-center justify-center rounded-[12px]"
          :class="[action.id === 'bookmark' && props.saved ? 'text-[var(--ctxa-favourite)]' : 'text-ctxa-ink', { 'opacity-30': action.id === 'previous' && props.previousDisabled }]"
          role="button" :tabindex="layer.exit || action.disabled ? -1 : 0" :aria-label="action.label" :aria-disabled="action.disabled"
          :aria-pressed="action.id === 'bookmark' ? Boolean(action.pressed) : undefined"
          @tap="!layer.exit && activateAction(action.id)"
        >
          <view class="h-[22px] w-[22px]" :class="[action.icon, { 'animate-bookmark-pop': action.id === 'bookmark' && bookmarkPopping }]" aria-hidden="true" />
        </view>
      </view>
      <view
        v-if="layer.mode === 'navigation' && hasShortcut"
        class="ctxa-dock-control ctxa-dock-shortcut ctxa-dock-shortcut--filled absolute left-1/2 top-[-8px] z-1 ml-[-24px] box-border h-[48px] w-[48px] flex items-center justify-center rounded-full bg-[var(--ctxa-surface-accent)]"
        role="button" :tabindex="layer.exit || props.busy || shortcutWaiting ? -1 : 0"
        :aria-label="props.session ? (props.progressOpen ? '收起练习进度' : props.progressCount ? `练习进度，${props.progressCount} 个单词未做完` : '练习进度') : shortcutWaiting ? '正在确认练习进度' : props.resumeLabel"
        :aria-expanded="props.session ? props.progressOpen : undefined"
        :aria-disabled="props.busy || shortcutWaiting"
        @tap="!layer.exit && resume()"
      >
        <!-- The progress drawer entry (Client ADR 0042), same icons as the native bar; close while open. -->
        <view class="h-[26px] w-[26px] text-ctxa-accent-strong" :class="props.session && props.progressOpen ? 'i-ph-x' : 'i-ph-clock-counter-clockwise'" aria-hidden="true" />
        <view v-if="props.session && !props.progressOpen && props.progressCount" class="absolute right-[-6px] top-[-4px] box-border h-[18px] min-w-[18px] rounded-[9px] bg-ctxa-action px-[5px] text-center text-[11px] text-ctxa-on-action font-700 leading-[18px]" aria-hidden="true">
          {{ props.progressCount > 99 ? '99+' : props.progressCount }}
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
/* Same four-layer progressive blur as the native bar (custom-tab-bar/index.wxss).
   The dock position matches the native tab host, and the backdrop stays put while the two dock shells exchange places. */
/* scoped: hidden unless the feature query below can mask it, so it pairs with that block. */
.ctxa-dock-backdrop__blur { display: none; }
@supports ((-webkit-mask-image: linear-gradient(#000, transparent)) or (mask-image: linear-gradient(#000, transparent))) {
  .ctxa-dock-backdrop__blur { display: block; }
  .ctxa-dock-backdrop__blur--1 { -webkit-backdrop-filter: blur(1px); backdrop-filter: blur(1px); -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 25%, #000 50%, transparent 62%); mask-image: linear-gradient(180deg, transparent 0%, #000 25%, #000 50%, transparent 62%); }
  .ctxa-dock-backdrop__blur--2 { -webkit-backdrop-filter: blur(2px); backdrop-filter: blur(2px); -webkit-mask-image: linear-gradient(180deg, transparent 25%, #000 50%, #000 62%, transparent 75%); mask-image: linear-gradient(180deg, transparent 25%, #000 50%, #000 62%, transparent 75%); }
  .ctxa-dock-backdrop__blur--3 { -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px); -webkit-mask-image: linear-gradient(180deg, transparent 50%, #000 62%, #000 75%, transparent 87%); mask-image: linear-gradient(180deg, transparent 50%, #000 62%, #000 75%, transparent 87%); }
  .ctxa-dock-backdrop__blur--4 { -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); -webkit-mask-image: linear-gradient(180deg, transparent 62%, #000 75%); mask-image: linear-gradient(180deg, transparent 62%, #000 75%); }
}
.ctxa-dock-dot { opacity: 0; transform: scale(0); transition: opacity 180ms ease, transform 260ms cubic-bezier(.34, 1.56, .64, 1); }
.ctxa-dock-dot--on { opacity: 1; transform: scale(1); }
.ctxa-dock-pop { animation: ctxa-dock-select 320ms cubic-bezier(.34, 1.56, .64, 1); }
@keyframes ctxa-dock-select {
  0% { transform: scale(.82); }
  55% { transform: scale(1.12); }
  100% { transform: scale(1); }
}
.ctxa-dock-control:active { opacity: .7; }
.ctxa-dock-shortcut--filled:active { opacity: 1; filter: brightness(.92); }
.ctxa-dock-enter { animation: ctxa-dock-rise 380ms cubic-bezier(.16, 1, .3, 1) 160ms both; }
.ctxa-dock-exit { animation: ctxa-dock-lower 220ms cubic-bezier(.4, 0, 1, 1) both; }
@keyframes ctxa-dock-rise {
  from { opacity: 0; transform: translateY(88px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes ctxa-dock-lower {
  from { opacity: 1; transform: translateY(0); }
  to { opacity: 0; transform: translateY(88px); }
}
@media (prefers-reduced-motion: reduce) {
  .ctxa-dock-pop { animation: none; }
  .ctxa-dock-dot { transition: none; }
  .ctxa-dock-enter { animation: none; }
  .ctxa-dock-exit { animation: none; visibility: hidden; }
}
/* #ifdef H5 */
.ctxa-dock-control:focus-visible { outline: 2px solid var(--ctxa-focus); outline-offset: -2px; }
/* #endif */
</style>
