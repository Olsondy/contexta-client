import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { progressDrawerCount, progressDrawerOpen, progressDrawerRequested } from '@/composables/progressDrawer'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { wordCardEntry } from '@/composables/wordCardEntry'
import { useLearningData } from '@/data/learning'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

/**
 * The dock's centre button (Client ADR 0042): it opens the progress drawer of unfinished question
 * groups. On the learning home it toggles the drawer; on other tabs it switches to the home, which
 * then opens it. Signed out, it leads to login like the pages do. Once the learning content is known to
 * hold no word for the current wordbook (nothing published or nothing chosen), there is no drawer to
 * open, so the button folds away until words arrive; while that is unknown it keeps its place.
 */
export function useSessionShortcut(enabled = true, home = false) {
  const account = useAccountStore()
  const openLogin = useLoginEntry()
  let active = false
  const signedOut = computed(() => enabled && !account.isAuthenticated.value
    && (account.sessionConfirmation.value === 'not-required' || account.sessionConfirmation.value === 'expired'))
  const owner = computed(() => account.sessionConfirmation.value === 'confirmed'
    ? account.currentAccount.value?.id
    : undefined)
  const learning = useLearningSnapshot(useLearningData())
  const noContent = computed(() => {
    const snapshot = learning.value
    if (!snapshot.ready)
      return false
    const wordbookId = snapshot.activeWordbookId ?? snapshot.wordbooks?.[0]?.id
    return !wordbookId || !snapshot.wordTracks.some(track => track.wordbookId === wordbookId)
  })
  const open = computed(() => Boolean(home && owner.value && progressDrawerOpen.value))
  const count = computed(() => {
    const value = progressDrawerCount.value
    return value && owner.value && value.accountId === owner.value ? value.count : 0
  })

  async function resume() {
    if (active && signedOut.value) {
      openLogin()
      return
    }
    if (!enabled || !active || !owner.value || noContent.value)
      return
    if (home) {
      progressDrawerOpen.value = !progressDrawerOpen.value
      return
    }
    progressDrawerRequested.value = true
    uni.switchTab({
      url: '/pages/index',
      fail: () => {
        progressDrawerRequested.value = false
        showToast('暂时无法打开练习进度，请重试', 'error')
      },
    })
  }
  onMounted(() => active = true)
  onShow(() => active = true)
  onHide(() => active = false)
  onUnmounted(() => active = false)
  watch(owner, () => {
    if (wordCardEntry.value?.accountId !== owner.value)
      wordCardEntry.value = null
    progressDrawerOpen.value = false
    progressDrawerRequested.value = false
  }, { flush: 'sync' })
  return {
    available: computed(() => signedOut.value || Boolean(enabled && owner.value && !noContent.value)),
    pending: computed(() => false),
    label: computed(() => {
      if (signedOut.value)
        return '登录后练习'
      if (open.value)
        return '收起练习进度'
      return count.value ? `练习进度，${count.value} 个单词未做完` : '练习进度'
    }),
    busy: computed(() => false),
    open,
    count,
    resume,
  }
}
