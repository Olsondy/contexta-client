<script setup lang="ts">
import type { PrimaryNavId } from '@/types/navigation'
import { pageBlurLeaveKey } from '@/composables/usePageBlurTransition'
import navigation from '@/config/navigation'

const props = defineProps<{
  active: PrimaryNavId
  resumable?: boolean
  resumePending?: boolean
  busy?: boolean
  resumeLabel?: string
}>()

const emit = defineEmits<{ resume: [] }>()
const beforeLeave = inject(pageBlurLeaveKey, null)

function handleItem(id: PrimaryNavId) {
  const item = navigation.find(value => value.id === id)
  if (!item)
    return
  if (item.id === props.active)
    return

  const navigate = (onFailure: () => void = () => {}) => {
    const options = {
      url: item.path,
      fail: onFailure,
    }

    // #ifdef MP-WEIXIN
    uni.switchTab(options)
    // #endif

    // #ifndef MP-WEIXIN
    uni.reLaunch(options)
    // #endif
  }

  if (beforeLeave)
    beforeLeave(navigate)
  else
    navigate()
}
</script>

<template>
  <CtxaFloatingDock :active="props.active" :resumable="props.resumable" :resume-pending="props.resumePending" :busy="props.busy" :resume-label="props.resumeLabel" @navigate="handleItem" @resume="emit('resume')" />
</template>
