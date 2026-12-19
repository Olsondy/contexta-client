import type { LearningDataFacade } from '@/data/learning'
import { onUnmounted, ref } from 'vue'

export function useLearningSnapshot(learning: LearningDataFacade) {
  const snapshot = ref(learning.getSnapshot())
  const unsubscribe = learning.subscribe(value => snapshot.value = value)
  onUnmounted(unsubscribe)
  return snapshot
}
