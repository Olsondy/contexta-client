# Contexta｜语境自修

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English · [简体中文](README.zh-CN.md)

Contexta (语境自修) is a mobile app for practicing English vocabulary in context. Learners pick a wordbook, choose the words they want to study, and work through short 5–10 minute sessions of context-based questions with instant feedback. Exam prep is one of several learning purposes; the current IELTS and TOEFL wordbooks are unofficial practice content.

Contexta currently ships as a WeChat Mini Program. The H5 web build is maintained in this repository but not deployed. The client only reads reviewed, versioned learning content and performs no AI generation at runtime; content, accounts and progress come from [contexta-server](https://github.com/Olsondy/contexta-server).

## Tech stack

- [uni-app](https://uniapp.dcloud.net.cn/) + [Vue 3](https://vuejs.org/)
- TypeScript + Vite
- UnoCSS + Iconify
- Vitest
- pnpm

## Repository layout

| Path | Contents |
| --- | --- |
| `src/` | App source: pages, components, domain logic, API adapters, styles and static assets |
| `contracts/server/` | Locked copy of the server's OpenAPI contract and fixtures |
| `scripts/` | Build, theme, contract sync and guardrail scripts |
| `test/` | Vitest suites |
| `docs/` | Product, architecture, design and decision records |
| `resources/` | Icon sources used to generate tab bar images |

## Quick start

Requirements: Node.js 22, pnpm 10.18.0 and [WeChat DevTools](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html).

```bash
git clone https://github.com/Olsondy/contexta-client.git
cd contexta-client
pnpm install
cp .env.example .env.development.local
```

In `.env.development.local`, set `UNI_MP_WEIXIN_APPID` to your own Mini Program AppID (a WeChat test AppID works), then either point `VITE_API_BASE_URL` at a running contexta-server or set `VITE_MOCK_PROVIDER_ENABLED=true` to use the built-in fixtures. Start the development build:

```bash
pnpm dev:mp-weixin
```

Import `dist/dev/mp-weixin` into WeChat DevTools. `pnpm dev:h5` serves the H5 build from a temporary snapshot of the source, so restart it after changing files. All variables are described in [`.env.example`](.env.example).

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev:mp-weixin` | Start the WeChat Mini Program development build (also `pnpm dev`) |
| `pnpm dev:h5` | Start the H5 development build |
| `pnpm lint` | Lint code and run the source guardrails |
| `pnpm type-check` | Check TypeScript types |
| `pnpm test` | Run the test suites |
| `pnpm build:mp-weixin:staging` | Build the WeChat Mini Program for the staging Server |
| `pnpm build:mp-weixin:production` | Build the WeChat Mini Program for the production Server (also `pnpm build`) |
| `pnpm build:h5` | Build H5 |
| `pnpm verify:mp-output` | Check the generated Mini Program output |

## Documentation

Project documentation is written in Simplified Chinese.

- Product: [Product overview](PRODUCT.md) · [MVP scope](docs/product/mvp-scope.md)
- Architecture: [Frontend architecture](docs/architecture/frontend.md) · [Server API contract](docs/architecture/api-contract-placeholder.md)
- Design: [Design system](DESIGN.md) · [UI/UX guidelines](docs/design/README.md)
- Decisions: [ADRs](docs/decisions/)

## Contributing

Issues and pull requests are welcome. Work on a branch rather than `main`, and write commit messages in English using `<type>: <description>` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`). Before opening a pull request, run `pnpm lint`, `pnpm type-check`, `pnpm test`, `pnpm build:h5`, `pnpm build:mp-weixin:production` and `pnpm verify:mp-output`; CI runs the same checks plus a secret scan. Build commands run in production mode and do not read `.env.development.local`, so pass the AppID as CI does, for example `UNI_MP_WEIXIN_APPID=wx0000000000000000 pnpm build:mp-weixin`.

## License

Source code is licensed under the [MIT License](LICENSE). Brand marks, buddy artwork, other bundled assets and fonts are excluded; see [Third-party notices](THIRD_PARTY_NOTICES.md). Report security issues privately as described in the [security policy](SECURITY.md).
