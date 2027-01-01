# Contexta｜语境自修

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[English](README.md) · 简体中文

Contexta｜语境自修是一款在语境中练习英语词汇的移动端应用。学习者选择词本和想学的单词，通过 5–10 分钟的短训练完成语境题组并获得即时反馈。备考是其中一类学习用途；现有的雅思、托福词本均为非官方练习内容。

Contexta 目前以微信小程序形式发布；H5 构建在本仓库中持续维护，但尚未上线。客户端只读取经审核、按版本发布的学习内容，运行时不调用 AI 生成；内容、账户与学习进度由 [contexta-server](https://github.com/Olsondy/contexta-server) 提供。

## 技术栈

- [uni-app](https://uniapp.dcloud.net.cn/) + [Vue 3](https://vuejs.org/)
- TypeScript + Vite
- UnoCSS + Iconify
- Vitest
- pnpm

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `src/` | 应用源码：页面、组件、领域逻辑、API 适配、样式与静态资源 |
| `contracts/server/` | 锁定的服务端 OpenAPI 契约与 fixtures |
| `scripts/` | 构建、主题、契约同步与护栏脚本 |
| `test/` | Vitest 测试 |
| `docs/` | 产品、架构、设计与决策记录 |
| `resources/` | 生成 Tab 栏图片用的图标源文件 |

## 快速开始

环境要求：Node.js 22、pnpm 10.18.0 与[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)。

```bash
git clone https://github.com/Olsondy/contexta-client.git
cd contexta-client
pnpm install
cp .env.example .env.development.local
```

在 `.env.development.local` 中把 `UNI_MP_WEIXIN_APPID` 改为你自己的小程序 AppID（微信测试号也可以），再把 `VITE_API_BASE_URL` 指向运行中的 contexta-server，或设置 `VITE_MOCK_PROVIDER_ENABLED=true` 使用内置 fixtures。然后启动开发构建：

```bash
pnpm dev:mp-weixin
```

在微信开发者工具中导入 `dist/dev/mp-weixin`。`pnpm dev:h5` 在临时源码快照中启动 H5，修改文件后需重启。全部变量说明见 [`.env.example`](.env.example)。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev:mp-weixin` | 启动微信小程序开发构建（同 `pnpm dev`） |
| `pnpm dev:h5` | 启动 H5 开发构建 |
| `pnpm lint` | 代码规范与源码护栏检查 |
| `pnpm type-check` | TypeScript 类型检查 |
| `pnpm test` | 运行测试 |
| `pnpm build:mp-weixin:staging` | 构建连接 staging 的微信小程序 |
| `pnpm build:mp-weixin:production` | 构建连接 production 的微信小程序（同 `pnpm build`） |
| `pnpm build:h5` | 构建 H5 |
| `pnpm verify:mp-output` | 检查小程序生成产物 |

## 项目文档

- 产品：[产品说明](PRODUCT.md) · [MVP 范围](docs/product/mvp-scope.md)
- 架构：[前端架构](docs/architecture/frontend.md) · [服务端 API 契约](docs/architecture/api-contract-placeholder.md)
- 设计：[设计系统](DESIGN.md) · [UI/UX 规范](docs/design/README.md)
- 决策：[ADR](docs/decisions/)

## 参与贡献

欢迎通过 Issue 或 Pull Request 参与。请在分支上工作而不是 `main`，提交信息使用英文 `<type>: <description>`（`feat`、`fix`、`refactor`、`docs`、`test`、`chore`、`perf`、`ci`）。发起 Pull Request 前请运行 `pnpm lint`、`pnpm type-check`、`pnpm test`、`pnpm build:h5`、`pnpm build:mp-weixin:production` 与 `pnpm verify:mp-output`；CI 会执行相同检查并扫描密钥。构建命令以 production 模式运行，不读取 `.env.development.local`，需要像 CI 一样传入 AppID，例如 `UNI_MP_WEIXIN_APPID=wx0000000000000000 pnpm build:mp-weixin`。

## 许可证

源代码使用 [MIT License](LICENSE)。品牌标识、伙伴形象等随附素材与字体不在 MIT 范围内，详见[第三方声明](THIRD_PARTY_NOTICES.md)；安全问题请按[安全策略](SECURITY.md)私下报告。
