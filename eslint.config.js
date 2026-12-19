import uni from '@uni-helper/eslint-config'

// Restrictions inherited from @uni-helper/eslint-config. Overriding a rule replaces its
// whole option list, so these must be repeated wherever `no-restricted-properties` is set.
const inheritedRestrictedProperties = [
  { property: '__proto__', message: 'Use `Object.getPrototypeOf` or `Object.setPrototypeOf` instead.' },
  { property: '__defineGetter__', message: 'Use `Object.defineProperty` instead.' },
  { property: '__defineSetter__', message: 'Use `Object.defineProperty` instead.' },
  { property: '__lookupGetter__', message: 'Use `Object.getOwnPropertyDescriptor` instead.' },
  { property: '__lookupSetter__', message: 'Use `Object.getOwnPropertyDescriptor` instead.' },
]

const noClearStorage = {
  object: 'uni',
  property: 'clearStorageSync',
  message: 'Never wipe all storage: it also deletes sessions, learning facts, preferences and idempotency keys. Remove only `ctxa.cache.*` keys through `services/app-cache.ts`.',
}

const noDirectRequest = {
  object: 'uni',
  property: 'request',
  message: 'Network calls belong in `src/api` (HTTP client) or a repository. Pages, components, stores and domain code go through a repository / facade instead.',
}

const sharedImportRestrictions = {
  paths: [
    {
      name: 'wot-design-uni',
      message: 'Wot Design Uni is installed but disabled. Use `Ctxa*` components unless the task explicitly asks for `wd-*`.',
    },
  ],
  patterns: [
    {
      group: ['../../*', '!../../package.json'],
      message: 'Import across layers with the `@/` alias (e.g. `@/domain/wordbooks`) instead of a deep relative path.',
    },
  ],
}

const uiLayerImportRestrictions = {
  group: ['@/api', '@/api/*', '@/repositories', '@/repositories/*'],
  message: 'Pages and components must not build HTTP clients or pick repositories. Use a composable, store or facade (`@/data/*`, `@/stores/*`, `@/services/*`).',
}

const domainImportRestrictions = {
  group: ['@/api', '@/api/*', '@/repositories', '@/repositories/*', '@/services/*', '@/stores/*', '@/adapters/*', '@/composables/*', '@/data/*', '@/pages/*', '@/components/*'],
  allowTypeImports: true,
  message: '`src/domain` holds pure, platform-free logic. Only type imports from outer layers are allowed; move runtime dependencies to a facade or repository.',
}

export default uni(
  {
    ignores: [
      '.agents/**',
      '.claude/agents/**',
      '.claude/skills/**',
      '.codex/**',
      '.github/agents/**',
      '.github/skills/**',
      '.impeccable/**',
    ],
    unocss: true,
  },
  {
    name: 'ctxa/boundaries',
    files: ['src/**/*.{ts,vue}'],
    rules: {
      'no-restricted-properties': ['error', ...inheritedRestrictedProperties, noClearStorage, noDirectRequest],
      'no-restricted-imports': ['error', sharedImportRestrictions],
    },
  },
  {
    name: 'ctxa/boundaries/network-layer',
    files: ['src/api/**', 'src/repositories/**', 'src/data/**/*repository.ts'],
    rules: {
      'no-restricted-properties': ['error', ...inheritedRestrictedProperties, noClearStorage],
    },
  },
  {
    name: 'ctxa/boundaries/ui-layer',
    files: ['src/pages/**/*.{ts,vue}', 'src/components/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': ['error', {
        ...sharedImportRestrictions,
        patterns: [...sharedImportRestrictions.patterns, uiLayerImportRestrictions],
      }],
    },
  },
  {
    name: 'ctxa/boundaries/domain',
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'ts/no-restricted-imports': ['error', {
        ...sharedImportRestrictions,
        patterns: [...sharedImportRestrictions.patterns, domainImportRestrictions],
      }],
    },
  },
)
