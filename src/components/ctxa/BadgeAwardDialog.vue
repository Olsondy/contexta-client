<script setup lang="ts">
import type { BadgeDefinition } from '@/domain/growth-badges'
import { playHaptic } from '@/services/haptics'

const props = defineProps<{ open: boolean, badges: readonly BadgeDefinition[], accountId: string | null }>()
const emit = defineEmits<{ close: [] }>()
// Hold the content through the shared shell's exit; subsequent items replace it on opening.
const displayed = ref(props.badges)
const bodyHeight = Math.max(220, Math.min(440, uni.getWindowInfo().windowHeight - 200))
const animated = ref(true)
let lastOpening = ''
// The dialog arrives in 220ms; the first medal then settles, its text follows.
const MEDAL_DELAY_MS = 220
const MEDAL_STAGGER_MS = 60
const MEDAL_LANDS_MS = 320
let hapticTimer: ReturnType<typeof setTimeout> | undefined
function medalDelay(index: number) {
  return { animationDelay: `${MEDAL_DELAY_MS + index * MEDAL_STAGGER_MS}ms` }
}
watch(() => [props.open, props.accountId] as const, ([open, owner], previous) => {
  const previousOwner = previous?.[1]
  if (owner !== previousOwner) {
    displayed.value = []
    lastOpening = ''
  }
  clearTimeout(hapticTimer)
  if (open) {
    const key = `${owner}:${props.badges.map(badge => badge.id).join(',')}`
    animated.value = lastOpening !== key
    lastOpening = key
    displayed.value = props.badges
    if (animated.value)
      hapticTimer = setTimeout(playHaptic, MEDAL_LANDS_MS, 'milestone')
  }
}, { immediate: true })
onUnmounted(() => clearTimeout(hapticTimer))
</script>

<template>
  <CtxaDialog
    :open="open"
    :animated="animated"
    title="获得新勋章"
    :block-badge-celebrations="false"
    @close="emit('close')"
  >
    <scroll-view scroll-y :style="{ height: `${bodyHeight}px` }">
      <view class="flex flex-col items-center pt-ctxa-5 text-center">
        <template v-if="displayed.length === 1">
          <view :class="{ 'badge-award__medal': animated }" :style="medalDelay(0)">
            <CtxaBadgeArt :src="displayed[0].colorUrl" :size="200" earned />
          </view>
          <view class="w-full flex flex-col items-center" :class="{ 'badge-award__copy': animated }">
            <text class="mt-ctxa-4 w-full break-words text-[28px] text-ctxa-ink font-700 leading-[1.4]">
              {{ displayed[0].name }}
            </text>
            <text class="mt-ctxa-2 text-[14px] text-ctxa-ink-secondary">
              {{ displayed[0].material === 'gold' ? '金色勋章' : '银色勋章' }}
            </text>
            <text class="mt-ctxa-2 text-[14px] text-ctxa-positive font-700">
              新勋章，已点亮
            </text>
            <text class="mt-ctxa-5 w-full break-words text-[16px] text-ctxa-ink-secondary leading-[1.65]">
              {{ displayed[0].description }}
            </text>
          </view>
        </template>
        <template v-else>
          <text class="text-[24px] text-ctxa-ink font-700 leading-[1.4]">
            获得 {{ displayed.length }} 枚新勋章
          </text>
          <view class="grid grid-cols-2 mt-ctxa-4 w-full gap-ctxa-3">
            <view v-for="(item, index) in displayed" :key="item.id" class="min-w-0 flex flex-col items-center" :class="{ 'badge-award__medal': animated }" :style="medalDelay(index)">
              <CtxaBadgeArt :src="item.colorUrl" :size="120" earned />
              <text class="mt-ctxa-2 w-full break-words text-[17px] text-ctxa-ink font-700">
                {{ item.name }}
              </text>
              <text class="mt-ctxa-1 text-[14px] text-ctxa-ink-secondary">
                {{ item.material === 'gold' ? '金色勋章' : '银色勋章' }}
              </text>
              <text class="mt-ctxa-2 w-full break-words text-[16px] text-ctxa-ink-secondary leading-[1.6]">
                {{ item.description }}
              </text>
            </view>
          </view>
        </template>
      </view>
    </scroll-view>
    <view class="mt-ctxa-6">
      <CtxaButton @click="emit('close')">
        继续
      </CtxaButton>
    </view>
  </CtxaDialog>
</template>

<style scoped>
.badge-award__medal {
  animation: badge-award-medal 320ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

.badge-award__copy {
  animation: badge-award-copy 200ms 420ms ease both;
}

@keyframes badge-award-medal {
  from { opacity: 0; transform: scale(0.9); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes badge-award-copy {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .badge-award__medal,
  .badge-award__copy { animation: none; }
}
</style>
