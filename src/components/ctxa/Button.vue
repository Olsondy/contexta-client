<script setup lang="ts">
const props = withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'quiet'
  size?: 'default' | 'compact'
  disabled?: boolean
  disabledAppearance?: 'muted' | 'stable'
  loading?: boolean
  block?: boolean
  ariaLabel?: string
  ariaExpanded?: boolean
  ariaControls?: string
  openType?: 'agreePrivacyAuthorization'
}>(), {
  variant: 'primary',
  size: 'default',
  disabled: false,
  disabledAppearance: 'muted',
  loading: false,
  block: true,
  ariaLabel: undefined,
  ariaExpanded: undefined,
  ariaControls: undefined,
})

const emit = defineEmits<{
  click: []
  agreePrivacyAuthorization: []
}>()

const buttonClass = computed(() => [
  `ctxa-button--${props.variant}`,
  { 'ctxa-button--block': props.block },
  { 'ctxa-button--stable-disabled': props.disabledAppearance === 'stable' },
])

function handleTap() {
  if (!props.disabled && !props.loading && !props.openType)
    emit('click')
}

function handlePrivacyAuthorization() {
  if (!props.disabled && !props.loading && props.openType === 'agreePrivacyAuthorization')
    emit('agreePrivacyAuthorization')
}
</script>

<template>
  <button
    class="ctxa-button"
    :class="buttonClass"
    :style="size === 'compact' ? { '--ctxa-button-height': '48px', '--ctxa-button-padding': '4px' } : undefined"
    :disabled="disabled || loading"
    :open-type="openType"
    :tabindex="disabled || loading ? -1 : 0"
    role="button"
    :aria-label="ariaLabel"
    :aria-expanded="ariaExpanded"
    :aria-controls="ariaControls"
    :aria-busy="loading ? 'true' : undefined"
    :aria-disabled="disabled || loading ? 'true' : undefined"
    @tap="handleTap"
    @agreeprivacyauthorization="handlePrivacyAuthorization"
  >
    <view v-if="loading" class="ctxa-button__loader" aria-hidden="true" />
    <slot v-else />
  </button>
</template>

<style scoped>
.ctxa-button {
  display: inline-flex;
  min-height: var(--ctxa-button-height, 52px);
  align-items: center;
  justify-content: center;
  gap: 9px;
  margin: 0;
  padding: 0 var(--ctxa-button-padding, 20px);
  border: 1px solid transparent;
  border-radius: var(--ctxa-radius-md);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.4;
  cursor: pointer;
  transition: transform 180ms var(--ctxa-ease), background-color 180ms ease, border-color 180ms ease;
}

.ctxa-button::after {
  border: 0;
}

.ctxa-button--block {
  width: 100%;
}

.ctxa-button--primary,
.ctxa-button--primary.ctxa-button--stable-disabled[disabled] {
  background: var(--ctxa-action);
  color: var(--ctxa-on-action);
}

.ctxa-button--secondary,
.ctxa-button--secondary.ctxa-button--stable-disabled[disabled] {
  border-color: var(--ctxa-line-strong);
  background: var(--ctxa-surface);
  color: var(--ctxa-ink);
}

.ctxa-button--quiet,
.ctxa-button--quiet.ctxa-button--stable-disabled[disabled] {
  min-height: 44px;
  background: transparent;
  color: var(--ctxa-accent-strong);
}

.ctxa-button:active:not([disabled]) {
  transform: scale(0.98);
}

.ctxa-button:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

/*
 * Disabled uses neutral tokens at full opacity: fading the light-theme accent left its
 * label near 2:1 contrast. Labels such as “等级 10 解锁” must stay readable.
 */
.ctxa-button[disabled] {
  cursor: not-allowed;
}

.ctxa-button--primary[disabled] {
  background: var(--ctxa-surface-strong);
  color: var(--ctxa-ink-secondary);
}

.ctxa-button--secondary[disabled] {
  border-color: var(--ctxa-line);
  color: var(--ctxa-ink-tertiary);
}

.ctxa-button--quiet[disabled] {
  color: var(--ctxa-ink-tertiary);
}

.ctxa-button__loader {
  width: 19px;
  height: 19px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: ctxa-spin 700ms linear infinite;
}

@keyframes ctxa-spin {
  to { transform: rotate(360deg); }
}
</style>
