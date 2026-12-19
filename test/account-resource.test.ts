import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useAccountResource } from '@/composables/useAccountResource'

const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
function setup<T>(request: () => Promise<T>, initial?: { value: T }) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const owner = ref<string | null>('first')
  const resource = scope.run(() => useAccountResource(() => owner.value, request, initial))!
  return { owner, resource }
}

describe('independent account resources', () => {
  it('deduplicates one resource without blocking another failure and retry', async () => {
    const slow = deferred<number>()
    const first = setup(() => slow.promise).resource
    const request = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(2)
    const second = setup(request).resource
    const pending = first.load()
    expect(first.load()).toBe(pending)
    await second.load()
    expect(second.failed.value).toBe(true)
    expect(second.waiting.value).toBe(false)
    await second.load()
    expect(second.value.value).toBe(2)
    expect(first.waiting.value).toBe(true)
    slow.resolve(1)
    await pending
    expect(first.value.value).toBe(1)
  })

  it('keeps confirmed content while refreshing and on refresh failure', async () => {
    const request = vi.fn<() => Promise<number>>().mockResolvedValueOnce(12).mockRejectedValueOnce(new Error('offline'))
    const { resource } = setup(request)
    await resource.load()
    const refresh = resource.load()
    expect(resource.value.value).toBe(12)
    expect(resource.waiting.value).toBe(false)
    await refresh
    expect(resource.value.value).toBe(12)
    expect(resource.ready.value).toBe(true)
    expect(resource.failed.value).toBe(true)
  })

  it('distinguishes unknown from successful null or an empty directory', async () => {
    const { resource } = setup(async () => null)
    expect(resource.ready.value).toBe(false)
    expect(resource.waiting.value).toBe(true)
    await resource.load()
    expect(resource.value.value).toBeNull()
    expect(resource.ready.value).toBe(true)
    expect(resource.waiting.value).toBe(false)
    const empty = setup(async () => [] as string[]).resource
    await empty.load()
    expect(empty.value.value).toEqual([])
    expect(empty.ready.value).toBe(true)
  })

  it('invalidates old responses and old finalizers even after returning to the same account', async () => {
    const old = deferred<number>()
    const current = deferred<number>()
    const request = vi.fn<() => Promise<number>>().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const { owner, resource } = setup(request)
    const previous = resource.load()
    await Promise.resolve()
    owner.value = 'second'
    owner.value = 'first'
    const next = resource.load()
    await Promise.resolve()
    old.resolve(10)
    await previous
    expect(resource.value.value).toBeNull()
    expect(resource.loading.value).toBe(true)
    expect(resource.load()).toBe(next)
    current.resolve(20)
    await next
    expect(resource.value.value).toBe(20)
  })

  it('does not start a read after its account was invalidated during scheduling', async () => {
    const request = vi.fn(async () => 1)
    const { owner, resource } = setup(request)
    const loading = resource.load()
    owner.value = null
    await loading
    await resource.load()
    expect(request).not.toHaveBeenCalled()
    expect(resource.ready.value).toBe(false)
  })

  it('ends a synchronous failure and permits a new attempt', async () => {
    const request = vi.fn<() => Promise<number>>().mockImplementationOnce(() => {
      throw new Error('sync')
    }).mockResolvedValueOnce(2)
    const { resource } = setup(request)
    await resource.load()
    expect(resource.failed.value).toBe(true)
    expect(resource.loading.value).toBe(false)
    await resource.load()
    expect(resource.value.value).toBe(2)
  })

  it('uses a confirmed seed only for its initial owner, and clears it on a day change', () => {
    const { owner, resource } = setup(async () => 9, { value: 8 })
    expect(resource.waiting.value).toBe(false)
    expect(resource.value.value).toBe(8)
    owner.value = 'first:next-day'
    expect(resource.ready.value).toBe(false)
    expect(resource.value.value).toBeNull()
  })
})
