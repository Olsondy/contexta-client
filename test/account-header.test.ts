import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'

const source = readFileSync('src/components/ctxa/AccountHeader.vue', 'utf8')
const script = ts.transpileModule(
  source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1].replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, ''),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText
const template = source.match(/<template>([\s\S]*)<\/template>/)![1]

function mount(props: Record<string, unknown>) {
  const emit = vi.fn()
  const api = runInNewContext(`${script}\n({ open, accessibleLabel })`, {
    computed,
    useImageResource: () => ({ loading: ref(false), ready: ref(false), images: ref([]) }),
    withDefaults: (_: unknown, defaults: Record<string, unknown>) => ({ ...defaults, ...props }),
    defineProps: () => ({}),
    defineEmits: () => emit,
  }) as { open: () => void, accessibleLabel: { value: string } }
  return { ...api, emit }
}

describe('profile header card (#99)', () => {
  it('opens 我的档案 from anywhere on the card unless the account is restoring', () => {
    const card = mount({ displayName: 'Mia', statusText: 'ID: 4a4f', actionLabel: '我的档案' })
    card.open()
    expect(card.emit).toHaveBeenCalledWith('open')
    expect(card.accessibleLabel.value).toBe('Mia，查看我的档案')
    const busy = mount({ displayName: 'Mia', statusText: '', busy: true })
    busy.open()
    expect(busy.emit).not.toHaveBeenCalled()
  })

  it('announces the login action when login is required', () => {
    const card = mount({ displayName: '未登录', statusText: '', actionLabel: '微信登录', showActionLabel: true })
    expect(card.accessibleLabel.value).toBe('未登录，微信登录')
  })

  it('keeps taps on the buddy and the buddy pill from opening the card, and has no chevron entry', () => {
    expect(template).toMatch(/ctxa-account-header__buddy[^>]*@tap\.stop/)
    expect(template).toMatch(/<slot name="pill" \/>/)
    expect(template.match(/@tap\.stop/g)).toHaveLength(2)
    expect(template).not.toContain('ctxa-account-header__entry')
  })
})
