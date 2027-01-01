# Project Overview

Contexta｜语境自修是面向多种学习用途词本的移动端英语语境练习词库与题库，核心体验是学习者选择词本后可频繁重复的 5–10 分钟短训练。雅思和托福只是学习用途示例，不定义产品或目标用户的范围上限。

本目录是独立的 `contexta-client` uni-app 仓库。父目录仅是工作区容器，**绝对禁止**向父目录写入应用源码、包元数据、构建产物或 Git 历史。

本文只写自动检查覆盖不到的规则。分层、存储、组件位置、图标集、禁用词、提交信息和包管理器等约束由 `pnpm lint`、`pnpm verify:mp-output` 与 git hooks 强制，报错信息会说明改法。

## 产品硬边界

- 这是已接入正式服务端契约的 MVP 客户端，不是原型或 Demo。生产与预发布必须使用 `remote` 数据源，**禁止**自动降级到 fixture。
- 服务端不在本仓库；锁定的 OpenAPI、跨边界 fixture 与来源 hash 位于 `contracts/server/`，正式接口语义以它为准。DTO 只存在于 repository / adapter。
- fixture 只用于自动化测试、UI 测试和显式本地故障复现（`VITE_MOCK_PROVIDER_ENABLED=true`），品牌名旁必须显示 `MOCK`；fixture 通过不等于真实环境验收。
- 账户、训练会话、当前词库与进度、收藏和学习统计属于同一远端数据边界，正式运行时必须属于同一正式用户和一致数据源。
- 当前发布与人工验收只聚焦微信小程序；H5 正式入口、真实 QQ Provider 联调和移动 H5 人工验收暂缓。H5 与小程序都必须登录正式账户后才能学习，**绝对禁止**本地访客学习、服务端匿名账户或未认证学习事实。
- 微信手机号绑定保持可选；手机号已属于其他活动账户时拒绝绑定，不转移、不合并、不迁移数据。未来 H5 短信登录命中微信先行绑定的手机号时，必须恢复该既有账户。
- 词本展示服务端确认的学习用途，题目与阅读场景属于内容语境，都不把考试写成产品目的（ADR 0026）。内容区域标记“非官方内容”，来源行使用通用标签，不写死考试名（ADR 0038）。
- Client 只读取人工审核并随不可变 Release 冻结的内容；**绝对禁止**新增 Prompt、实时生成、运行时 Agent 解释、用户触发的模型调用或生成类埋点。若法规或平台要求生成标识，先确认要求并通过独立 change 实施。
- 品牌固定为 `Contexta`，中文名“语境自修”；正式改名前小程序暂用“语境助手”（微信登记全称“奥尔森迪语境助手”），**不要**把代码中的“语境助手”改回“语境自修”。工程命名空间与本地存储键使用 `ctxa` / `Ctxa`；Logo 固定为 `04-context-lens.svg`。
- 未经当前任务明确授权，**不得添加**支付、生产 TTS 或分析埋点，也不得暗示未联调能力已经上线。

## 工作方式

- 功能和工单从最新 `main` 在 `.worktree/<branch>` 独立 worktree 中开发；主目录只用于查看、原型探索和同步 `main`。
- 修改前读取目标文件、相邻实现、相关测试和对应文档；可运行代码与已接受 ADR 共同定义当前基线。
- 保留用户已有改动，**禁止**回滚、覆盖或格式化当前任务之外的文件。
- 自动生成的声明只能由对应工具更新。
- 提交前运行与 `.github/workflows/check.yml` 一致的检查（含 gitleaks 密钥扫描，配置见 `.gitleaks.toml`）并修复全部失败；PR 只有在 `gh pr checks <n>` 全部通过后才能合并。
- 默认不启动任何浏览器自动化（包括 `ego-browser` 技能和 Codex 自带浏览器）。只有用户明确要求浏览器验证或必须依赖浏览器的操作时才调用；否则留给用户手动验证。
- 不虚构测试结果、后端契约、设计验收或生产能力。只有会改变产品、数据或安全语义的不确定项才询问用户。

## H5 构建隔离

主目录只运行微信小程序编译器；H5 只能用 `pnpm build:h5` / `pnpm dev:h5`（在临时副本运行，主目录修改后需重启）。不得在同一目录并行运行不同平台的编译器，也不得手工设置隔离标记或绕过拦截。H5 回归前后核对主目录 `src/pages.json`、`src/manifest.json` 和小程序 `app.json` 未被改写；误覆盖后必须先恢复微信配置和开发产物并做一次热更新检查，不能把修复留给用户。细则见 [UI 工程规则](docs/design/ENGINEERING_RULES.md#微信自定义底部导航回归)。

## 跨端与 UI

- 平台优先级见 [ADR 0007](docs/decisions/0007-adopt-wechat-mini-program-first-ui-baseline.md) 与 [ADR 0017](docs/decisions/0017-defer-h5-launch-and-reject-cross-account-phone-binding.md)：微信小程序是共享 UI 的首要实现，H5 只能在其稳定基线上渐进增强，不能反过来要求小程序模拟浏览器行为。
- `min()`、`clamp()`、`aspect-ratio`、`inset`、`100dvh`、`backdrop-filter`、`clip-path`、`mask-image`、`:focus-visible` 等能力不得成为关键几何、内容可见性或核心交互成立的唯一条件，必须有经微信真机验证的基线或降级。
- 验收顺序：静态检查与测试 → `build:mp-weixin:production`（含生成物检查） → 开发者工具辅助排查 → 微信真机视觉与触控验收。**禁止**用“能编译”或模拟器截图代替真机验证；只在模拟器出现、真机不复现的差异不作为缺陷修复；未完成真机验证时明确标记为未验证。
- 设计令牌必须在实际消费它们的微信原生自定义组件边界内可用；新增或修改共享组件时结合生成物和真机检查 style isolation、slot、主题类与 UnoCSS 全局类的作用域。同一节点不得编译出重复 WXML 事件属性；H5 键盘、hover 等增强按平台隔离，共享模板不要求实现 Enter / Space 键盘激活。
- 优先复用现有 `Ctxa*` 组件、repository / facade、设计令牌（`ctxa-*`）和路由约定；新增组件前先确认不能复用，涉及领域转换、repository 或状态机时补充 Vitest。
- `button` 只用于视觉形态就是按钮的控件；图标入口、文本链接、导航项、列表行、卡片、选择项和开关都不用 button，微信 `button open-type` 能力除外。
- 样式默认用 UnoCSS；scoped CSS 只承载工具类无法可靠表达的规则，口径见 [UI 工程规则](docs/design/ENGINEERING_RULES.md#unocss-优先)。图标默认用 Hugeicons，Phosphor 用于需要 regular / fill 成对状态的位置，Bootstrap Icons 作最后备选。
- 共用一个圆角分组容器的列表行，按压态只整行铺底色并用 `hover-class` 实现，不缩放、位移或加阴影；缩放按压只用于自带完整表面的卡片、选项块和按钮（见 [交互实现](docs/design/ENGINEERING_RULES.md#交互实现)）。
- 触控目标至少 44×44px，正文至少 16px；必须有非颜色状态线索和 reduced-motion 行为。点击或触控后不增加额外焦点边框或光圈；H5 键盘导航保留 `:focus-visible` 焦点，形状跟随可见控件。常态描边、选中和对错边框不受此限。
- 用户可见文案只说明用户能做什么、当前状态和操作后果，不展示 `服务端`、`remote`、`fixture`、DTO、presetId、幂等键等实现机制。
- H5 保持最大宽度受控的移动舞台，当前阶段不新增桌面导航或宽屏信息架构。

## 安全边界

- 微信 code、短信验证码、手机号证明、access / refresh credential 和完整手机号不得进入 URL、日志、埋点或可复制错误详情；客户端不得包含微信 AppSecret。
- token 的读取、附加、失效与刷新只位于 API、账户 repository 与会话服务边界；页面不读取 token。
- 本地校验、倒计时和按钮禁用不能替代服务端鉴权、限流、防重放、号码唯一性、事务与审计。

## 文档

文档必须反映实际实现，只在改动改变下列事实时更新：

- 产品范围、核心循环、完成语义或品牌 → `PRODUCT.md`、`docs/product/mvp-scope.md`
- 目录职责、页面职责、状态边界、数据源或跨端架构 → `docs/architecture/frontend.md`
- API 路径、DTO、鉴权、幂等、迁移或错误码 → `docs/architecture/api-contract-placeholder.md`
- 全局视觉方向、令牌、字体或组件哲学 → `DESIGN.md`、`src/styles/tokens.css`
- 页面、组件、交互、状态或可访问性 → `docs/design/UI_DESIGN.md`；UI 工程规则与验证方式 → `docs/design/ENGINEERING_RULES.md`
- 影响面广且难以逆转的新决策 → 新增连续编号 ADR，并在 [决策记录索引](docs/decisions/README.md) 登记主题；不静默改写已接受 ADR
- 实施进度、验收结果、锁定的 API 版本和日期 → 对应 ADR 的状态行或验收小节，以及对应工单

本文只承载硬规则和文档索引，**禁止**写入实施状态、验收进度、API 版本号、日期、分支经过或已由 ADR 记录的产品决策。新增文档前先确认现有文档是否已承担该职责，**禁止**创建内容重复或结论冲突的第二份规范。

## 必读文档

- 产品范围、用户流程或品牌 → [PRODUCT.md](PRODUCT.md)、[MVP 范围](docs/product/mvp-scope.md)
- 架构、数据源、账户、启动或持久化 → [前端架构](docs/architecture/frontend.md)、[账户与同步 ADR 0006](docs/decisions/0006-adopt-platform-accounts-and-backend-sync.md)
- API、认证、QQ / 微信账户边界、手机号或同步 → [API 契约锁定说明](docs/architecture/api-contract-placeholder.md)、[ADR 0016](docs/decisions/0016-separate-mvp-wechat-and-qq-accounts.md)、[ADR 0017](docs/decisions/0017-defer-h5-launch-and-reject-cross-account-phone-binding.md)、[静默登录 ADR 0039](docs/decisions/0039-sign-in-silently-before-privacy-consent.md)（ADR 0008 仅作已取代的历史参考）
- UI、组件、主题、字体、动效或可访问性 → [DESIGN.md](DESIGN.md)、[UI 设计规范](docs/design/UI_DESIGN.md)、[UI 工程规则](docs/design/ENGINEERING_RULES.md)；新增页面或异步区域还须遵守[异步加载标准](docs/design/UI_DESIGN.md#异步页面与资源加载标准)
- 新做 UI 原型或查找既有原型 → [原型索引](https://github.com/Olsondy/contexta-resources/blob/main/assets/client/prototypes/README.md)。新原型和索引更新在私有 `contexta-resources` 仓库的 `assets/client/prototypes/` 提交，Client 工单记录资源链接。动手前先读该仓库根目录的 `AGENTS.md`：同步并核对正式版的令牌与共享组件，不以旧原型为样式依据。Logo 探索资产只在用户明确要求时阅读
- 其他具体功能（导航、每日目标、伙伴、勋章、词组浏览、付费词本、分享挑战、协议同意等）→ 先在 [决策记录索引](docs/decisions/README.md) 按主题找到对应 ADR

## Agent skills

### Issue tracker

Issues are tracked in this repository's GitHub Issues using the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default five-role triage label vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository with root domain context and ADRs under `docs/decisions/`. See `docs/agents/domain.md`.
