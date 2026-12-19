import type { ShareChallenge, ShareChallengeAnswer, ShareChallengeResult } from '@/domain/share-challenge'
import { computed, ref } from 'vue'
import {
  challengeAnswer,
  OwnShareChallengeError,
  ShareChallengeNotFoundError,
  ShareChallengeUnavailableError,
} from '@/domain/share-challenge'

type AvailableChallenge = Extract<ShareChallenge, { status: 'available' }>

export type ShareChallengeStatus = 'loading' | 'ready' | 'missing' | 'unavailable' | 'error'

export interface ShareChallengeDependencies {
  read: (token: string) => Promise<ShareChallenge>
  answer: (input: { token: string, answer: ShareChallengeAnswer, idempotencyKey: string }) => Promise<ShareChallengeResult>
  createId?: () => string
}

function createLocalId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 3) | 8).toString(16)
  })
}

/**
 * The challenge page (Client ADR 0044 §5): read the question, answer it once, then show the result.
 * The sharer's own question stays locked; a question gone from the release leads to its wordbook.
 */
export function useShareChallenge(dependencies: ShareChallengeDependencies) {
  const createId = dependencies.createId ?? createLocalId
  const status = ref<ShareChallengeStatus>('loading')
  const challenge = ref<AvailableChallenge | null>(null)
  /** Where an unavailable question sends the friend. */
  const wordbookId = ref<string | null>(null)
  const ownRejected = ref(false)
  const selectedChoiceId = ref<string | null>(null)
  const result = ref<ShareChallengeResult | null>(null)
  const answering = ref(false)
  let token = ''
  // A retry of the same choice reuses its key, so a lost response cannot count twice.
  let attempt: { choiceId: string, key: string } | null = null

  const own = computed(() => Boolean(challenge.value?.sharedByMe) || ownRejected.value)
  const locked = computed(() => own.value || answering.value || result.value !== null)

  function becomeUnavailable(id: string | null) {
    wordbookId.value = id ?? challenge.value?.wordbookId ?? null
    status.value = 'unavailable'
  }

  async function load(nextToken: string) {
    token = nextToken
    status.value = 'loading'
    try {
      const read = await dependencies.read(token)
      wordbookId.value = read.wordbookId
      if (read.status === 'unavailable') {
        becomeUnavailable(read.wordbookId)
        return
      }
      challenge.value = read
      status.value = 'ready'
    }
    catch (error) {
      status.value = error instanceof ShareChallengeNotFoundError ? 'missing' : 'error'
    }
  }

  /** Resolves false when the answer could not be sent and may be tried again. */
  async function choose(choiceId: string): Promise<boolean> {
    if (!challenge.value || locked.value)
      return true
    if (attempt?.choiceId !== choiceId)
      attempt = { choiceId, key: createId() }
    selectedChoiceId.value = choiceId
    answering.value = true
    try {
      result.value = await dependencies.answer({
        token,
        answer: challengeAnswer(challenge.value.question, choiceId),
        idempotencyKey: attempt.key,
      })
      return true
    }
    catch (error) {
      selectedChoiceId.value = null
      if (error instanceof OwnShareChallengeError) {
        ownRejected.value = true
        return true
      }
      if (error instanceof ShareChallengeUnavailableError) {
        becomeUnavailable(error.wordbookId)
        return true
      }
      return false
    }
    finally {
      answering.value = false
    }
  }

  return { status, challenge, wordbookId, own, locked, selectedChoiceId, result, answering, load, choose }
}
