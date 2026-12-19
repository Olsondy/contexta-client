<script setup lang="ts">
import { useImageResource } from '@/composables/useImageResource'

const props = withDefaults(defineProps<{
  displayName: string
  statusText: string
  actionLabel?: string
  showActionLabel?: boolean
  hasBadges?: boolean
  avatarUrl?: string | null
  avatarFallbackUrl?: string | null
  busy?: boolean
  active?: boolean
  /** Account level from the Server; omitted until the configured level is known. */
  level?: number | null
  /** "季度会员" etc. for a member: a crown seal on the avatar (Client ADR 0043 §3); null otherwise. */
  memberLabel?: string | null
}>(), {
  actionLabel: '查看账户资料',
  showActionLabel: false,
  hasBadges: false,
  active: true,
})

const emit = defineEmits<{
  open: []
}>()

// Announced as "昵称，查看我的档案"; the inner controls carry their own labels.
const accessibleLabel = computed(() => {
  const name = props.memberLabel ? `${props.displayName}，${props.memberLabel}` : props.displayName
  return props.showActionLabel ? `${name}，${props.actionLabel}` : `${name}，查看${props.actionLabel}`
})
const avatar = useImageResource(() => props.avatarUrl, () => props.avatarUrl ? props.avatarFallbackUrl : null)

function open() {
  if (!props.busy)
    emit('open')
}
</script>

<template>
  <!-- #99: identity and the buddy share one card; the whole card opens 我的档案 and its own controls stop the tap. -->
  <view
    class="ctxa-account-header relative min-h-[140px] w-full flex flex-col justify-between gap-[14px] overflow-hidden rounded-[24px] bg-ctxa-buddy-stage p-[16px]"
    :class="{ 'ctxa-account-header--paused': !active }"
    hover-class="ctxa-account-header--pressed"
    :tabindex="busy ? -1 : 0"
    role="button"
    :aria-label="accessibleLabel"
    :aria-busy="busy ? 'true' : undefined"
    :aria-disabled="busy ? 'true' : undefined"
    @tap="open"
  >
    <!-- The right edge of the card is the wall the buddy peeks from. -->
    <view class="ctxa-account-header__buddy pointer-events-none absolute bottom-0 left-0 right-0 top-0" @tap.stop>
      <slot name="buddy" />
    </view>

    <view class="ctxa-account-header__identity relative z-1 flex items-center gap-[12px]">
      <!-- The chip row beside the avatar is full up to the buddy, so membership is a seal on the avatar. -->
      <view class="relative flex-none">
        <view class="ctxa-account-header__avatar-frame relative h-[64px] w-[64px] flex flex-none items-center justify-center overflow-hidden rounded-[20px] bg-ctxa-surface-muted text-[28px] text-ctxa-accent-strong" aria-hidden="true">
          <view
            v-if="avatar.loading.value"
            class="ctxa-account-header__placeholder absolute bottom-0 left-0 right-0 top-0"
          />
          <image
            v-for="image in avatar.images.value"
            :key="image.key"
            class="ctxa-account-header__image absolute bottom-0 left-0 right-0 top-0 h-full w-full"
            :class="avatar.ready.value ? 'opacity-100' : 'opacity-0'"
            :src="image.src"
            mode="aspectFill"
            @load="avatar.loaded(image)"
            @error="avatar.failed(image)"
          />
          <view v-if="!avatar.loading.value && !avatar.ready.value" class="ctxa-account-header__unauthenticated relative h-full w-full">
            <view class="ctxa-account-header__unauthenticated-head absolute left-1/2 top-[12px] h-[22px] w-[22px] rounded-ctxa-round" />
            <view class="ctxa-account-header__unauthenticated-body absolute bottom-[-9px] left-1/2 h-[35px] w-[46px] rounded-t-ctxa-round" />
          </view>
        </view>
        <view
          v-if="memberLabel"
          class="ctxa-account-header__seal absolute bottom-[-5px] right-[-5px] h-[24px] w-[24px] flex items-center justify-center rounded-ctxa-round bg-ctxa-surface text-ctxa-accent"
          aria-hidden="true"
        >
          <view class="i-hugeicons-crown h-[14px] w-[14px]" />
        </view>
      </view>
      <view class="min-w-0 flex flex-1 flex-col gap-[4px]">
        <view class="min-w-0 flex items-center gap-ctxa-2">
          <text class="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[20px] text-ctxa-ink font-700 leading-[1.25] tracking-[-0.02em]">
            {{ displayName }}
          </text>
          <view
            v-if="busy"
            class="ctxa-account-header__spinner h-[14px] w-[14px] flex-none border-2 border-ctxa-line-strong border-t-ctxa-accent-strong rounded-ctxa-round border-solid"
            aria-hidden="true"
          />
        </view>
        <slot name="status" />
        <view
          v-if="level || hasBadges"
          class="flex items-center gap-[5px] whitespace-nowrap tabular-nums"
        >
          <text
            v-if="level"
            class="h-[20px] flex flex-none items-center rounded-ctxa-round bg-ctxa-buddy-stage-chip px-[7px] text-[11px] text-ctxa-accent-strong font-700 leading-none"
            :aria-label="`等级 ${level}`"
          >
            Lv {{ level }}
          </text>
          <slot name="badges" />
        </view>
        <view v-if="showActionLabel" class="flex items-center gap-[2px] text-[13px] text-ctxa-accent-strong font-700 leading-[1.4]" aria-hidden="true">
          <text>{{ actionLabel }}</text>
          <view class="i-hugeicons-arrow-right-01 h-[14px] w-[14px] flex-none" />
        </view>
      </view>
    </view>

    <view class="relative z-1 max-w-full self-start" @tap.stop>
      <slot name="pill" />
    </view>
  </view>
</template>

<style scoped>
.ctxa-account-header {
  cursor: pointer;
  /* A compositing layer keeps the rounded clip around the peeking buddy on iOS. */
  transform: translateZ(0);
  transition: transform 160ms var(--ctxa-ease), opacity 160ms ease;
}

.ctxa-account-header--pressed:not([aria-disabled='true']) {
  transform: translateZ(0) scale(0.985);
}

.ctxa-account-header[aria-disabled='true'] {
  cursor: wait;
  opacity: 0.56;
}

/* The identity runs up to the head of the buddy at rest, about 68% of the card. */
.ctxa-account-header__identity {
  max-width: 68%;
}

.ctxa-account-header__seal {
  box-shadow: 0 0 0 2px var(--ctxa-buddy-stage);
}

.ctxa-account-header__avatar-frame {
  box-shadow:
    inset 0 0 0 1px var(--ctxa-avatar-frame),
    var(--ctxa-shadow-avatar);
}

.ctxa-account-header__image {
  transition: opacity 200ms ease;
}

.ctxa-account-header__placeholder {
  animation: ctxa-avatar-wait 1.4s ease-in-out infinite alternate;
  background: var(--ctxa-surface-strong);
}

.ctxa-account-header--paused .ctxa-account-header__placeholder {
  animation-play-state: paused;
}

.ctxa-account-header__unauthenticated {
  background: var(--ctxa-surface-muted);
}

.ctxa-account-header__unauthenticated-head,
.ctxa-account-header__unauthenticated-body {
  background: var(--ctxa-accent-strong);
  opacity: 0.78;
  transform: translateX(-50%);
}

/* #ifdef H5 */
.ctxa-account-header:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 3px;
}
/* #endif */

.ctxa-account-header__spinner {
  animation: ctxa-account-spin 700ms linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-account-header,
  .ctxa-account-header__image {
    transition: none;
  }

  .ctxa-account-header__placeholder,
  .ctxa-account-header__spinner {
    animation: none;
  }
}

@keyframes ctxa-avatar-wait {
  to { opacity: 0.45; }
}

@keyframes ctxa-account-spin {
  to { transform: rotate(360deg); }
}
</style>
