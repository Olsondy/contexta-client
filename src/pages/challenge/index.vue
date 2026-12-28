<script setup lang="ts">
import type { ChallengeResultDialog } from '@/domain/share-challenge'
import { useAudioPlayback } from '@/composables/useAudioPlayback'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useShareChallenge } from '@/composables/useShareChallenge'
import { useLearningData } from '@/data/learning'
import { projectSessionQuestion } from '@/domain/session-presentation'
import {
  challengeResultDialog,
  challengeSharePayload,
  challengeWordbookBar,
  DEFAULT_SHARE_PATH,
  SHARE_TOKEN_QUERY_KEY,
} from '@/domain/share-challenge'
import { normalizeShareToken } from '@/services/acquisition-source'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

// 挑战页 (Client ADR 0044 §5, prototype practice/challenge-share): a friend answers one shared question.
// It gives no XP, points, goal progress or buddy reaction, and reports no practice time.
definePage({ layout: false })

const pageCanvasStyle = usePageCanvas()
const account = useAccountStore()
const learning = useLearningData()
const snapshot = useLearningSnapshot(learning)
const openLogin = useLoginEntry()
const audio = useAudioPlayback()
const challengeState = useShareChallenge({
  read: token => learning.getShareChallenge(token),
  answer: input => learning.answerShareChallenge(input),
})
const { status, challenge, wordbookId, own, locked, selectedChoiceId, result } = challengeState

const token = ref<string | null>(null)
const loginRequired = computed(() => !account.isAuthenticated.value)
const translationsOpen = ref(false)
const explanationOpen = ref(false)
const resultDialog = ref<ChallengeResultDialog | null>(null)
const resultDialogOpen = ref(false)

const header = computed(() => challenge.value?.word ?? null)
const question = computed(() => {
  if (result.value)
    return projectSessionQuestion(result.value.question, true)
  return challenge.value ? projectSessionQuestion(challenge.value.question, false) : null
})
const wordbook = computed(() => snapshot.value.wordbooks.find(item => item.id === wordbookId.value) ?? null)
const wordbookBar = computed(() => (wordbook.value ? challengeWordbookBar(wordbook.value) : null))
const barVisible = computed(() => Boolean(wordbookBar.value) && (result.value !== null || own.value))

async function load() {
  if (!token.value) {
    status.value = 'missing'
    return
  }
  try {
    await bootstrapApplication()
  }
  catch {
    status.value = 'error'
    return
  }
  if (loginRequired.value)
    return
  await challengeState.load(token.value)
  // The wordbook bar reads the catalog; a failure there only leaves the bar out.
  if (wordbookId.value)
    learning.loadWordbooks().catch(() => undefined)
}

// The result opens as a dialog (Client ADR 0044 §5, revised 2026-12-15): the choices keep the
// right / wrong marks on the page behind it, and the dialog sets this answer against everyone else's
// once the question has enough answers. It carries no share button (WeChat 运营规范 2.5.1).
async function choose(choiceId: string) {
  const before = result.value
  if (!(await challengeState.choose(choiceId))) {
    showToast('答案没有提交，请重试', 'error')
    return
  }
  if (!result.value || result.value === before || !question.value)
    return
  resultDialog.value = challengeResultDialog(result.value.correct, question.value.choices, question.value.questionType, result.value.questionAccuracy)
  resultDialogOpen.value = true
}

function openExplanation() {
  resultDialogOpen.value = false
  explanationOpen.value = true
}

function wordbookUrl(id: string) {
  return `/pages/wordbooks/index?wordbook=${encodeURIComponent(id)}&from=challenge`
}

function goLearn() {
  if (wordbookId.value)
    uni.navigateTo({ url: wordbookUrl(wordbookId.value) })
}

function goBack() {
  uni.navigateBack({ fail: () => uni.reLaunch({ url: '/pages/index' }) })
}

function goHome() {
  uni.reLaunch({ url: '/pages/index' })
}

// The question left the wordbook's current release: go straight to the wordbook.
watch(status, (next) => {
  if (next === 'unavailable' && wordbookId.value)
    uni.redirectTo({ url: wordbookUrl(wordbookId.value) })
})

watch(loginRequired, (required, was) => {
  if (was && !required && status.value === 'loading')
    void load()
})

// The capsule's 转发 forwards the same link, still counted on the original sharer's token.
onShareAppMessage(() => {
  if (!token.value || !header.value?.word)
    return { path: DEFAULT_SHARE_PATH }
  return challengeSharePayload(header.value.word, { token: token.value })
})

onLoad((query) => {
  const raw = query?.[SHARE_TOKEN_QUERY_KEY]
  token.value = normalizeShareToken(typeof raw === 'string' ? decodeURIComponent(raw) : raw) ?? null
  void load()
})
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell>
    <view class="challenge-page relative min-h-screen bg-ctxa-canvas text-ctxa-ink">
      <CtxaPracticeHeader
        v-if="status === 'ready' && challenge && header && question"
        :word="header.word"
        :phonetics="header.phonetics"
        :audio="{ id: audio.state.id, status: audio.state.status }"
        :reset-key="challenge.question.questionId"
        @back="goBack"
        @play="audio.play($event)"
      >
        <view class="px-[20px] pb-[calc(118px+env(safe-area-inset-bottom))]" data-page-motion data-animation-controller="true">
          <view data-animate style="--stagger: 0">
            <CtxaQuestionBody
              :question="question"
              :source-label="`语境练习 · ${question.source}`"
              :translations-open="translationsOpen"
              :selected-choice-id="selectedChoiceId"
              :answered="result !== null"
              :disabled="locked"
              :audio-id="challenge.question.context.audioAssetId ?? null"
              :audio="{ id: audio.state.id, status: audio.state.status }"
              @choose="choose"
              @toggle-translations="translationsOpen = !translationsOpen"
              @play="audio.play($event)"
            />
          </view>
          <text v-if="own" class="mt-[14px] block text-[14px] text-ctxa-ink-secondary leading-[1.6]">
            自己分享的题请在练习中作答
          </text>
          <template v-if="result">
            <view
              class="challenge-reveal mt-[18px] min-h-[52px] flex items-center justify-between border-b border-ctxa-line border-b-solid text-[16px] font-700"
              :class="{ 'challenge-reveal--open': explanationOpen }"
              role="button"
              tabindex="0"
              :aria-expanded="explanationOpen"
              @tap="explanationOpen = !explanationOpen"
            >
              <text>查看解析</text>
              <view class="challenge-reveal__icon i-hugeicons-arrow-down-01 text-[18px] text-ctxa-ink-tertiary" aria-hidden="true" />
            </view>
            <CtxaQuestionExplanation v-if="explanationOpen" :question="question" />
          </template>
        </view>
      </CtxaPracticeHeader>

      <!-- The practice header itself waits, so back works and nothing sits under the status bar. -->
      <CtxaPracticeHeader
        v-else-if="status === 'loading' && !loginRequired"
        loading
        word=""
        :phonetics="{ us: '', uk: '' }"
        :audio="{ id: null, status: 'idle' }"
        reset-key="loading"
        @back="goBack"
      >
        <CtxaQuestionSkeleton label="题目加载中" />
      </CtxaPracticeHeader>

      <view v-else-if="status !== 'unavailable'" class="ctxa-page-enter box-border min-h-screen flex flex-col items-center justify-center px-[20px] text-center">
        <text class="block text-[23px] text-ctxa-ink font-700 tracking-[-0.03em]">
          {{ loginRequired ? '登录后作答' : status === 'missing' ? '这道题找不到了' : '题目没有载入' }}
        </text>
        <view class="mt-[30px] w-full">
          <CtxaButton v-if="loginRequired" @click="openLogin">
            登录
          </CtxaButton>
          <CtxaButton v-else-if="status === 'error'" @click="load">
            重新载入
          </CtxaButton>
          <CtxaButton :variant="loginRequired || status === 'error' ? 'quiet' : undefined" @click="goHome">
            去学习首页
          </CtxaButton>
        </view>
      </view>

      <view
        v-if="status === 'ready' && barVisible && wordbookBar"
        class="challenge-bar fixed bottom-0 left-[12px] right-[12px] z-20 mb-[calc(12px+env(safe-area-inset-bottom))] flex items-center gap-[12px] rounded-[22px] bg-ctxa-surface p-[10px] shadow-ctxa-nav"
        role="group"
        :aria-label="`来自词本 ${wordbookBar.title}`"
      >
        <image class="h-[56px] w-[40px] flex-none rounded-[7px] bg-ctxa-surface-strong" :src="wordbookBar.coverUrl" mode="aspectFill" aria-hidden="true" />
        <view class="min-w-0 flex-1">
          <text class="block overflow-hidden text-ellipsis whitespace-nowrap text-[15px] text-ctxa-ink font-700">
            {{ wordbookBar.title }}
          </text>
          <view class="mt-[3px] flex items-center gap-[4px] text-[13px] text-ctxa-ink-tertiary">
            <view v-if="wordbookBar.locked" class="i-ph-lock-simple" aria-label="付费词本" />
            <text>{{ wordbookBar.meta }}</text>
          </view>
        </view>
        <CtxaButton class="flex-none" :block="false" @click="goLearn">
          去学习
        </CtxaButton>
      </view>

      <CtxaDialog
        :open="resultDialogOpen && Boolean(resultDialog)"
        :title="resultDialog?.heading ?? '答题结果'"
        close-label="关闭结果，回看本题"
        @close="resultDialogOpen = false"
      >
        <view v-if="resultDialog" class="flex flex-col items-center pt-ctxa-3 text-center">
          <view
            class="h-[56px] w-[56px] flex items-center justify-center rounded-ctxa-round text-[28px] text-ctxa-surface"
            :class="resultDialog.correct ? 'bg-ctxa-positive' : 'bg-ctxa-negative'"
            aria-hidden="true"
          >
            <view :class="resultDialog.correct ? 'i-hugeicons-tick-01' : 'i-hugeicons-multiplication-sign'" />
          </view>
          <text class="mt-ctxa-4 text-[23px] text-ctxa-ink font-700 leading-[1.35]">
            {{ resultDialog.heading }}
          </text>
          <text v-if="resultDialog.answer" class="mt-ctxa-2 w-full break-words text-[16px] text-ctxa-ink-secondary leading-[1.5]">
            正确答案：{{ resultDialog.answer }}
          </text>
          <view
            v-if="resultDialog.stat"
            class="mt-ctxa-4 box-border w-full rounded-ctxa-md bg-ctxa-surface-strong px-ctxa-4 py-ctxa-3 text-[16px] text-ctxa-ink leading-[1.5]"
            :aria-label="resultDialog.stat.text"
          >
            <text>{{ resultDialog.stat.before }}</text>
            <text class="text-[20px] font-700 tabular-nums" :class="resultDialog.correct ? 'text-ctxa-positive' : 'text-ctxa-accent-strong'">
              {{ resultDialog.stat.value }}
            </text>
            <text>{{ resultDialog.stat.after }}</text>
          </view>
        </view>
        <view class="mt-ctxa-5">
          <CtxaButton @click="openExplanation">
            查看解析
          </CtxaButton>
        </view>
      </CtxaDialog>
    </view>
  </CtxaAppShell>
</template>

<style scoped>
/* Scoped CSS is reserved for state selectors, motion and platform-specific geometry. */
.challenge-reveal__icon {
  transition: transform 200ms var(--ctxa-ease);
}

.challenge-reveal--open .challenge-reveal__icon {
  transform: rotate(180deg);
}

.challenge-bar {
  animation: challenge-rise 360ms var(--ctxa-ease) both;
}

@keyframes challenge-rise {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .challenge-bar {
    animation: none;
  }

  .challenge-reveal__icon {
    transition: none;
  }
}
</style>
