<script setup lang="ts">
const props = withDefaults(defineProps<{
  value: number
  label?: string
}>(), {
  label: '训练进度',
})

const width = computed(() => `${Math.max(0, Math.min(1, props.value)) * 100}%`)
</script>

<template>
  <view class="progress-wrap">
    <view
      class="progress"
      role="progressbar"
      :aria-label="label"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="Math.round(value * 100)"
    >
      <view class="progress__value" :style="{ width }" />
    </view>
  </view>
</template>

<style scoped>
.progress-wrap {
  width: 100%;
  padding: 3px 0;
}

.progress {
  height: 4px;
  overflow: hidden;
  border-radius: var(--ctxa-radius-round);
  background: var(--ctxa-surface-strong);
}

.progress__value {
  height: 100%;
  border-radius: inherit;
  background: var(--ctxa-accent);
  transition: width 280ms var(--ctxa-ease);
}
</style>
