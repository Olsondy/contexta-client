<script setup lang="ts">
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { computed, ref, watch } from 'vue'
import { buddyArtLayers } from '@/domain/buddy/manifest'

// Static buddy thumbnail for grids: the bundle background with every layer at rest, never animated.
// A missing bundle or a layer that fails to load shows a quiet image placeholder; the caller always
// prints the buddy's name next to it.

const props = defineProps<{
  bundle: BuddyBundle | null
  loading?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

const failed = ref(false)
const images = ref<{ key: number, url: string, ready: boolean }[]>([])
let revision = 0
const ready = computed(() => images.value.length > 0 && images.value.every(image => image.ready))

function reset() {
  failed.value = false
  images.value = (props.bundle ? buddyArtLayers(props.bundle) : []).map(layer => ({ key: ++revision, url: layer.url, ready: false })) ?? []
}
watch(() => props.bundle ? `${props.bundle.buddyId}:${props.bundle.form}:${props.bundle.version}:${buddyArtLayers(props.bundle).map(layer => layer.url).join('|')}` : '', reset, { immediate: true, flush: 'sync' })

function retry() {
  if (props.bundle)
    reset()
  else
    emit('retry')
}

function loaded(image: typeof images.value[number]) {
  if (images.value.some(current => current.key === image.key))
    image.ready = true
}
function fail(image: typeof images.value[number]) {
  if (images.value.some(current => current.key === image.key))
    failed.value = true
}
</script>

<template>
  <!-- A padding-box square, so the thumbnail keeps its shape without aspect-ratio. -->
  <view class="relative w-full overflow-hidden rounded-ctxa-sm pb-[100%]">
    <view
      v-if="bundle && !failed"
      class="ctxa-resource-image absolute left-0 top-0 h-full w-full"
      :style="{ background: `var(--ctxa-buddy-stage, ${bundle.background})`, opacity: ready ? 1 : 0 }"
    >
      <image
        v-for="image in images"
        :key="image.key"
        class="absolute left-0 top-0 h-full w-full"
        :src="image.url"
        mode="scaleToFill"
        @load="loaded(image)"
        @error="fail(image)"
      />
    </view>
    <view v-if="!ready || failed" class="absolute left-0 top-0 h-full w-full flex flex-col items-center justify-center bg-ctxa-surface-muted text-ctxa-ink-tertiary">
      <template v-if="failed || !bundle && !loading">
        <view class="i-hugeicons-image-01 h-[24px] w-[24px]" aria-hidden="true" />
        <view class="min-h-[44px] min-w-[44px] flex items-center justify-center text-[12px] text-ctxa-accent-strong" role="button" tabindex="0" aria-label="重新加载伙伴图片" @tap.stop="retry">
          重试
        </view>
      </template>
    </view>
  </view>
</template>
