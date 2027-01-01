# Contexta｜语境自修 UI 工程规则

> 阅读顺序：[全局设计系统](../../DESIGN.md) → [UI 设计](UI_DESIGN.md) → **工程规则**

## 文档职责

本文定义 UI 代码如何组织、设计令牌如何落地，以及变更交付前如何验证。页面视觉和交互结果以 [UI_DESIGN.md](UI_DESIGN.md) 为准，全局令牌以根目录 [DESIGN.md](../../DESIGN.md) 与 `src/styles/tokens.css` 为准。

## 技术与 MVP 边界

- 使用 Vue 3 Composition API、TypeScript、uni-app 组件和 pnpm。
- 共享 UI 遵循 [ADR 0007](../decisions/0007-adopt-wechat-mini-program-first-ui-baseline.md)：微信小程序先实现、先做运行时验收，H5 后验证并只做渐进增强。两端都按 [ADR 0019](../decisions/0019-require-formal-account-on-all-platforms.md) 要求登录正式账户后使用学习功能。
- 账户和学习数据已通过锁定契约与 remote repository 接入：页面只依赖 repository/facade，生产与预发布使用 `remote`；`fixture` 通过带 `MOCK` 标识的显式模式支持自动化测试、UI 测试和本地故障复现。
- 微信小程序使用微信正式账户，H5 保留待正式联调的 QQ 授权入口；两端未登录时都不得读取或修改学习事实。H5 手机号按钮暂时隐藏，手机号代码继续保留。支付、TTS、分析和 Agent 服务仍需独立明确授权。
- 按语义使用 `view`、`text`、`navigator`、`button` 等 uni-app 组件；`button` / `uni-button` 只允许在控件视觉形态就是按钮时使用（如 `CtxaButton` 承载的实心/描边按钮），不作为通用可点击容器，也不用于纯图标入口、文本链接、列表行、导航项、选择项和开关等非按钮形态的交互。
- 核心内容、关键尺寸、滚动和主要操作不得依赖 `document`、`window`、`HTMLElement`、`getComputedStyle`、浏览器 `requestAnimationFrame` 或 `ResizeObserver`。H5 专属能力必须条件编译或封装在平台 adapter；需要布局测量时必须提供微信小程序等价实现。
- H5 以居中的移动舞台呈现，小程序占满设备宽度；常规安全区通过 `env(safe-area-inset-*)` 处理，小程序顶部品牌栏额外使用真实菜单胶囊矩形计算左右保留区。带共享 Header 的页面必须在页面 `<script setup>` 顶层直接注册 `onPageScroll`，再把 `scrollTop` 交给共享 `useAppHeaderScroll()`，由 `CtxaAppShell` 将吸附态传给 `CtxaAppHeader`；不得把页面生命周期只注册在微信自定义组件内或藏进 composable。宽屏 H5 的 Header 可以在页面顶部状态对齐移动舞台，但进入吸附态后必须改用浏览器视口顶部坐标，背景从视口顶部开始且不保留舞台圆角。半透明背景必须覆盖状态栏安全区并作为无模糊能力时的稳定降级，支持 `backdrop-filter` 的运行时再渐进增强为模糊效果；颜色统一使用 Light / Dark 语义令牌。
- 微信小程序全局 WXSS 不使用通配选择器 `*`、`*::before` 或 `*::after`；全局 `box-sizing` 必须列出实际 uni-app 基础元素，基于 `prefers-reduced-motion` 的通配降级规则只在 H5 编译。构建后需确认 `dist/build/mp-weixin-production/app.wxss` 未生成微信 WXSS 编译器不支持的通配选择器。
- `min()`、`max()`、`clamp()`、`aspect-ratio`、`inset`、`100dvh`、`backdrop-filter`、`clip-path`、`mask-image` 和 `:focus-visible` 不能成为关键几何、内容可见性或核心交互成立的唯一条件；使用前必须提供经微信真机验证的稳定基线或降级。
- `pnpm build:mp-weixin:production` 成功只证明编译完成，开发者工具模拟器也不能代表真机渲染；WXSS、WXML、字体、组件隔离、布局和触控以真机结果作为最终标准。

## 微信小程序优先实现流程

涉及共享页面、产品组件、应用壳层、主题、字体、路由交互或样式的任务，按以下顺序实施：

1. 先设计不依赖浏览器 DOM 和高级 CSS 的微信小程序稳定基线；核心内容必须有明确尺寸来源和可操作的降级形态。
2. 执行 `pnpm build:mp-weixin:production`，检查对应页面和组件的 WXML / WXSS，而不是只查看终端退出码。
3. 使用微信开发者工具完成编译、日志、网络、状态复现和基础交互排查；模拟器截图只作辅助，不作为视觉兼容性的最终证据。
4. 在微信真机验证主要状态、Light / Dark、安全区、滚动、swiper / scroll-view、固定操作区、字体、触控和核心交互。
5. 最后验证移动 H5，并把 blur、复杂裁切、浏览器键盘焦点或宽屏舞台作为可移除的增强层。

跨端构建共用 `src/pages.json`、`src/manifest.json` 等生成文件，具体隔离与导航恢复检查见下文“微信自定义底部导航回归”。

仅在模拟器出现、真机不复现的视觉差异不进入生产样式修复范围。开发环境无法执行真机验证时，交付说明必须写明“未验证”或阻塞原因；不得把 H5 截图、fixture 成功、小程序构建成功或模拟器截图描述为真机验收完成。

## 加载设计交付流程

所有新增页面和异步区域的 UX 改造都执行本流程，并遵守 [异步页面与资源加载标准](UI_DESIGN.md#异步页面与资源加载标准)。普通缺陷修复沿用已确认方案时可直接修复与验证，不重复要求用户确认相同方案。

1. **检查现状。** 读取正式页面、已消费组件、状态来源与对应测试，列明数据依赖、固定几何、各资源就绪事件、加载／失败／空结果和动效容器。已有处理有效的部分保留；不得仅因页面有网络请求就认定存在缺陷。记录可复现时序与源码位置。
2. **先做可比较的原型。** 优先扩展现有原型，先校准当前正式布局，再做优化版本。明确 MOCK，与正式账户和接口隔离。独立控制元数据、次级数据与图片延迟，模拟三种入场到达时机、首次／返回、成功／空／失败与局部重试；给出当前基线和优化方案对照。简单计时占位不能替代图片真实 load／error，预览图也要处理加载失败。
3. **确认后实施。** 用户确认原型后再改正式页面。复用共享 Ctxa 组件、令牌、状态边界与已经通过验收的动效；以原生图片事件标记就绪，以请求身份和账户身份隔离旧响应。同类重复逻辑可提取小型共享编排，不为单页重做完整框架。
4. **有界验证。** 为状态与并发边界补充有意义的行为测试，执行与改动相称的检查、小程序构建及 WXML／WXSS 检查。必须验证 CSS 级联和动画结束后的终态，而非只验证 phase 或类名存在；公共样式改变同时检查所有消费页。开发服务在运行时确认热更新产物和四个自定义菜单完整；主目录不运行 H5 编译器。
5. **真机验收与记录。** 交付微信真机慢网、两主题及触控检查，未完成则准确标记待验收；只有用户确认后更新验收状态。提交推送遵循当前用户授权，不能把原型确认写成正式页面验收。一次检查统一收集问题、一次集中修正、最多再确认一轮，避免无边界反复润色。

## 代码组织

```text
src/
├── adapters/            平台登录等宿主能力适配
├── api/                 typed uni.request 与协议错误
├── components/ctxa/    小型、可复用的产品级 UI 组件
├── composables/         页面可复用状态与交互编排
├── config/              fixture / remote 运行时配置
├── data/learning/       学习 repository、DTO、持久化与 facade
├── domain/              纯业务转换与测试用确定性学习内容
├── pages/               路由入口与页面级编排
├── repositories/        账户 repository 与临时远端路径
├── services/            会话存储、启动、受控缓存和账户/学习数据源协调
├── stores/              跨页面账户状态与本机显示偏好
├── styles/              全局设计令牌与基础样式
└── types/               领域类型
```

- `src/domain/learning-content.ts` 定义测试 fixture 使用的单词题组、题目内容、覆盖信息、双音标、1–2 项词性释义、相关词汇和完成状态；正式内容来自服务端 Active Release。
- `src/data/learning` 统一训练会话、双词库进度、收藏和统计；正式账户通过 remote repository 读写，显式 fixture 使用专用本地命名空间。未登录状态不得绑定学习 repository，页面不得维护第二份收藏或训练进度。
- `src/domain/session.ts` 保留框架无关的 reducer 测试；运行页面的会话恢复和持久化以 learning facade 为边界。
- `src/stores/preferences.ts` 是主题偏好、解析后主题与默认发音的唯一状态边界；持久化键为 `ctxa.preferences.v1`。页面不得各自监听系统主题或维护第二份偏好。
- `src/services/app-cache.ts` 只统计和删除 `ctxa.cache.*` 命名空间中的可再生成临时数据。账户会话、学习事实、偏好、安装标识和请求幂等键不属于“缓存”，不得被缓存清理操作删除。
- `CtxaAppShell` 统一消费账户会话确认状态；确认失败时由壳层替换整页内容并隐藏微信自定义 tab bar，页面不得各自复制全局错误页或弹出启动失败 Toast。业务资源缓存只能在会话确认成功后读取。
- `src/services/learning-summary-storage.ts` 只保存按正式账户隔离的最近一次进度与统计摘要，属于服务端事实的只读快照，不纳入 `ctxa.cache.*`，也不能用于绕过全局会话确认。
- 页面负责路由、视觉呈现和页面级浮层，不承载可独立测试的业务转换。
- 可复用产品组件放在 `src/components/ctxa`，避免复制按钮、选项、导航和浮层规则。
- fixture 数据保持确定、可离线和可测试；remote DTO 只在 adapter/repository 内映射。正式路径、token 生命周期和错误码以锁定的 `docs/architecture/api-contract-placeholder.md` 为准。

## 设计令牌与样式

- 新增用户可见品牌文案统一使用 `Contexta`；启动页、关于页或品牌组合首次完整呈现时使用 `Contexta｜语境自修`。
- 小程序注册名与渠道标题使用“语境自修”；“语境”是日常中文简称。旧 `Toelix` 只允许出现在迁移说明与历史 ADR。
- 客户端仓库与包名使用 `contexta-client`；产品组件、CSS 自定义属性、UnoCSS 工具类、运行时 UI 类名和本地存储键统一使用 `ctxa` / `Ctxa` 命名空间。
- 当前 UI 使用 02 紫灰与中性画布，`src/styles/tokens.css` 是唯一配色编辑源。`action`、`focus`、导航与 Header 角色通过语义别名消费基础色；Logo 和真实内容素材保留自身配色。
- `pnpm theme:prepare` 生成宿主 `src/theme.json`、原生导航 `theme.generated.wxss`、12 张 Phosphor PNG 与 `src/uni.scss` 默认颜色区。开发与构建自动运行，`pnpm theme:check` 校验同步状态。生成颜色与图标不手改。
- `adapters/theme.ts` 为宿主 API 和品牌开场提供生成的颜色；开场捕获开始时的配色，页面主题仍按偏好更新。普通 Vue 组件继续使用 CSS token，不各自写色表。
- 微信全部业务页（四个一级页及档案、勋章、伙伴、首次引导、练习、词库）通过首节点 `page-meta` 与 `usePageCanvas` 把真实 `page` 背景同步到已解析主题，不能只给 AppShell 内部加主题类。iOS 下拉回弹露出的是宿主窗口背景，颜色跟随微信系统主题，页面 CSS 画不进该区域（真机排查确认），`page-meta` 窗口背景属性也无效。只能由 AppShell 调用 `syncHostTheme`：`onShow` 负责返回该页时同步；新打开的页面在组件创建前已经 show，所以在 `onReady` 同步并于 600ms 后补一次，单独在 `onReady` 调用在真机上不总是生效。这些页禁用空默认 layout，避免 `page-meta` 被包进自定义组件。`page-canvas.generated.css` 从令牌生成浅色默认／系统深色首帧底色，手动主题由 `page-meta` 覆盖；宿主窗口仍通过主题配置与 `syncHostTheme` 同步。不以这些设置承诺消除微信切页间隙，真机重点检查浅色停留后切换不露深色底。
- 图标、选项、等级标签、目标档位与状态容器使用中性底；选中、正误和发音控件以对应文字、边框及图标表达。主按钮使用 `action / on-action`，颜色对比检查覆盖两套主题。
- 普通组件只消费 `src/styles/tokens.css` 中的 `--ctxa-*` 语义令牌，不判断主题名称，不通过查询参数拼接 CSS 类。
- 设计令牌必须在实际消费它们的微信原生自定义组件边界内可用；是否存在 `page` / `:root`、style isolation 或 slot 继承问题，以生成物检查和微信真机复现为准，不能只根据模拟器渲染差异下结论。新增或修改 `Ctxa*` 组件时仍必须检查组件 options、slot 内容、主题 class、全局 UnoCSS utility 与 scoped WXSS 的生成后作用域。
- 颜色、间距、圆角、阴影和缓动优先使用共享令牌，避免页面级一次性色值。
- UnoCSS 的 `border` / `border-t` / `border-b` 只设置宽度；描边控件必须同时声明 `border-solid`（或对应边的 style）和语义边框色。小程序生成物必须包含实际消费的 `border-style`，不能依赖浏览器 reset 或仅检查宽度、颜色。
- 强调色原色不直接承载小字、按钮文字和焦点；这些角色使用满足对比度的 `--ctxa-accent`、`--ctxa-accent-strong` 或 `--ctxa-ink`。
- 正向和错误色仅用于状态反馈，并同时配合文字、图标或形状变化。
- 图标使用 UnoCSS 提供的 Iconify 集合，默认使用 Hugeicons；缺少语义与视觉都合适的图标时，Bootstrap Icons（`bi`）只作最后备选。同一组件或状态组优先保持同一图标族与一致笔画密度。底部一级导航与收藏心形固定使用 Phosphor regular / fill 状态对；该例外不改变其他界面的默认选型。Carbon 当前未安装。不使用 emoji 或 Unicode 字符充当界面图标。
- 一级导航使用 Phosphor `heart`、`target`、`user` 与 Hugeicons `biceps-flexed` 的 regular / fill 本地 PNG。悬浮栏高 64px、图标 23px、触控高 48px，以实心图标、强调色与 4px 圆点表达状态，不使用滑动背景，不显示常驻文字标签但保留可访问名称。只有主动点击的实例以 180ms 弹跳（`popIndex`），缓存页恢复直接显示；弹跳与正文景深退场并行，路由等待两者完成，不串联两段延迟。练习图标 `biceps-flexed` 的选中态来自 `resources/icons/biceps-flexed-fill.svg`。
- H5 最大宽度、安全区和外层舞台由共享布局控制，不扩展桌面导航。

### 字体资源

- 仓库不包含字体文件，`scripts/check-source-guardrails.mjs` 拒绝提交 TTF / OTF / WOFF / WOFF2，并要求 `@font-face` 地址位于 `https://assets.mycontexta.com/fonts/`。
- `src/styles/fonts.css` 只编译到 H5，声明 Satoshi 300/400/500/700/900、品牌 Jaldi 700 与仓耳渔阳体 W02 / W05 的托管 WOFF2。微信小程序在启动时通过 `wx.loadFontFace` 加载同一组文件；`src/styles/tokens.css` 只通过 `--ctxa-font-ui`、`--ctxa-font-brand`、`--ctxa-font-word` 与 `--ctxa-font-phonetic` 分配用途，不在页面重复声明字体家族。
- `pnpm font:prepare:full` 从 `.local/fonts/`（或 `FONT_SOURCE_DIR`）读取仓耳渔阳体 W01–W05 TTF 与 Satoshi 官方 WOFF2/WOFF，在 `.local/fonts/full/` 生成对象存储上传集：使用 FontTools `pyftsubset --unicodes='*'` 生成完整覆盖的仓耳渔阳体，原样拷贝 Satoshi，并从固定版本 `@fontsource` 包复制 Jaldi；manifest 记录来源和产物 SHA256。对象存储文件名必须与 `src/styles/fonts.css` 和 `src/App.vue` 一致。
- Satoshi 注册 300/400/500/700/900 五个字重，当前设计角色只消费 400/700，其余为后续角色预留；Jaldi 只交付品牌使用的 700；仓耳渔阳体加载 W02 / W05 对应 400/700，且全局关闭字体合成。页面和组件可以声明正式字重，不能依赖浏览器伪粗体。
- 字体授权通知随 `src/static/font-licenses/NOTICE.txt` 分发。Jaldi 遵循 SIL Open Font License 1.1；Satoshi 资产为 Fontshare / Indian Type Foundry 官方分发文件（WOFF2 与官方下载包逐字节一致，SHA-256 已核对），ITF Free Font License 明确允许自托管到自有服务器/CDN 与 App 嵌入，前提是文件保持官方原样且不公开再分发；仓耳渔阳体可以嵌入、修改和再分发，但不得单独销售，修改或子集版本继续遵循仓耳免费商用字体授权。

### UnoCSS 优先

UnoCSS 是新页面和组件的默认样式实现层。开发时先在模板中使用 UnoCSS 完成静态样式，不得先写一整块 scoped CSS，再把 UnoCSS 仅用于图标或少量布局。

以下样式默认使用 UnoCSS：

- 布局、定位、层级、宽高、间距、对齐和溢出处理。
- 字号、字重、行高、字距、颜色和文本对齐。
- 背景、边框、圆角、阴影及普通响应式规则。
- 可由 variant 稳定表达的 hover、focus、active、disabled 和 reduced-motion 状态。

以下场景可以保留 scoped CSS：

- `@keyframes`、需要统一编排的过渡动画，以及运行时手势或离场状态。
- 伪元素、复杂的父子或属性组合选择器，以及依赖 DOM 关系的状态样式。
- `:deep()` 子组件覆盖和第三方组件兼容样式。
- 3D 翻转、`translateZ`、`backface-visibility`、`-webkit-*` 等 Safari/WebKit 合成兼容规则。
- UnoCSS 无法在 H5 与目标小程序端稳定生成或保持相同语义的规则；此类规则先提供微信小程序基线，再使用 scoped CSS 或 H5 条件编译增强。
- 微信小程序生成的 WXSS 未初始化完整 `--un-*` transform 变量时，共享模板不得使用 UnoCSS 的 `translate-*`、`rotate-*`、`scale-*` 或 `skew-*` 组合式工具类承担关键几何；此类样式允许使用语义类名，并在组件 scoped CSS 中直接声明完整 `transform`。不得用小程序构建成功或 H5 中的 preflight 默认值推断微信运行时有效。
- 内容驱动且包含多项联动重排的媒体查询；能够用普通响应式 variant 清晰表达时仍优先 UnoCSS。

`pnpm lint` 通过 `scripts/check-scoped-styles.mjs` 机械执行上述边界：`<style scoped>` 中纯类名选择器（如 `.card`、`.card.card--open`）上的布局、定位、尺寸、间距、排版、颜色、背景、边框和圆角声明会被拒绝。`@keyframes`、`@supports`、`prefers-reduced-motion` 媒体查询、`#ifdef` 平台块、伪元素与伪类、组合器与属性选择器、`:deep()`，以及 transform、transition、animation、自定义属性和 `-webkit-*` 声明不受检查。确属 UnoCSS 无法可靠表达的规则，在该规则前或规则内写 `/* scoped: <原因> */` 豁免。

检查前已存在的违规冻结在 `scripts/scoped-style-baseline.json`，只有基线外的新违规会失败。基线只能缩小：清理后检查会提示陈旧条目，运行 `pnpm lint:styles --prune` 并提交更小的基线；不得手工向基线添加条目。

使用 UnoCSS 时遵守以下优先级规则：

- 同一 CSS 属性应只有一个明确的最终来源；不要让工具类和 scoped CSS 同时声明同一属性，除非是有意的状态、断点或兼容覆盖。
- 全局基础类、uni-app 组件默认样式或子组件 scoped 样式可能晚于 UnoCSS 加载。遇到覆盖时先消除重复声明或将最终值放到更具体的元素/variant 上，不得直接提高全局 UnoCSS `important` 级别。
- 确实需要覆盖已知全局基础类时，可对单个工具类使用 UnoCSS `!` 优先级，并在代码评审时说明被覆盖的来源；禁止为了省事给整组类统一加 `!`。
- uni-app `button` 迁移为工具类时必须显式确认 `margin`、`padding`、`border`、`background` 和伪元素重置；只设置单侧 margin 不等于清除了组件默认的 `auto` margin。
- 使用边框宽度时同时声明边框样式，例如 `border border-solid`，避免不同端的默认 `border-style` 造成差异。
- 字重只使用正式角色；Satoshi 拉丁字符使用 400/700，品牌 Jaldi 使用 700，仓耳渔阳体中文加载 W02（400）与 W05（700），500 落到 400、600 落到 700，不依赖浏览器伪粗体。
- 基础类与尺寸/形态 variant 不得分别声明相互冲突的工具类；把最终值直接放在具体 variant 元素上，避免依赖生成顺序。
- 颜色、间距、圆角和阴影优先使用 `uno.config.ts` 已映射的 `ctxa-*` 语义令牌。缺少可复用语义时先补令牌映射，只有不可复用的精确布局值才使用任意值工具类。
- 关键布局使用任意值或高级 CSS 时，必须说明稳定的微信尺寸来源；不得用 `width: auto`、`height: auto` 配合绝对定位子节点和未验证的比例属性形成可坍塌尺寸链。

页面样式迁移或新增完成后，先使用微信开发者工具完成全量编译和辅助排查，再以微信真机验证实际尺寸、可见性、字体、触控和交互状态，最后在 H5 全量刷新中验证；Safari 验收不能只依赖开发服务器的 CSS 热更新。H5 可检查 computed style，小程序应结合生成 WXSS、开发者工具日志和真机结果，模拟器布局面板不能单独证明真机缺陷。

## 路由与可复现状态

首页进入语境练习时必须携带所选单词和当前词库：

```text
/pages/session/index?word=prized&wordbook=toefl
/pages/session/index?word=congratulation&wordbook=ielts
/pages/session/index?word=construction&wordbook=toefl
```

未知 `word` / `wordbook` 值只用于 repository 查找，并回退到当前数据源提供的首个合法词条；不允许把查询字符串直接渲染为题目内容或考试名称。

以下参数用于复现页面状态：

```text
/pages/session/index?word=prized&mode=loading
/pages/session/index?word=prized&mode=error
/pages/session/index?word=prized&mode=empty
```

不再支持 `palette` 查询参数或多主题预览。新增页面级状态时应提供确定性的触发方式，避免依赖偶发网络或计时条件验收。

## 交互实现

- 所有新增页面和后续进入主要内容或布局修改范围的现有页面，必须遵循 [UI 设计规范的全局页面进入动效](UI_DESIGN.md#全局页面进入动效)。现有 `.ctxa-page-enter` 的 360ms 整页入场属于待迁移方式，新页面不得复制。
- 页面通过 `usePageEntranceMotion()` 获取一次性的进入控制状态，根容器统一添加 `data-page-motion` 并绑定 `data-animation-controller`；只在最多三个首屏逻辑分组容器上使用 `data-animate` 和 `--stagger: 0 | 1 | 2`，不在每个子元素上重复标记。
- 页面进入参数统一从 `src/styles/tokens.css` 的 `--ctxa-motion-page-arrival-*` token 获取，公共选择器与 `ctxa-page-slide-enter` 关键帧位于 `src/styles/base.css`。页面 scoped CSS 只保留页面特有的局部动效，不得复制全局页面进入规则。
- `AppShell`、顶部栏、底部导航、卡片外壳、布局容器、堆叠装饰层和 Skeleton 外壳必须保持稳定，不参与整体位移。进入动效只在每次路由进入时执行一次，组件局部状态更新不得重置页面控制器。
- Skeleton 与真实内容在同一占位内以不超过 220ms 的局部落定动效交接；关键稳定数值的 CountUp 不超过 460ms。正确与收藏状态图标使用 180ms 单向减速的共享 `animate-settle-in`，错误状态图标使用 220ms 的共享 `animate-head-shake`，且都只变换图标；正确、错误、收藏、换词、展开和浮层状态使用局部动效，不继承页面 stagger。
- `button` / `uni-button` 采用形态优先标准：只允许用于视觉形态就是按钮的控件（有可见按钮表面，如 `CtxaButton` 承载的确认、提交、继续、重试）；非按钮形态的交互一律不使用，包括纯图标入口（返回、收藏、关闭等）、文本链接、swiper 封面、分页指示、卡片、列表行、导航项、选择项和开关，即使它们承载独立动作。
- 非按钮形态的交互改用符合结构职责的 `view`、`navigator` 等组件，并补齐 `role`、`tabindex`、可访问名称、`aria-current` / `aria-pressed`、Enter / Space 操作和可见焦点；去掉 `uni-button` 不等于去掉交互语义或可访问性。
- 唯一例外是微信小程序宿主强制要求 `button` 的能力（`button open-type`，如手机号、头像选择），且只允许出现在宿主强制场景，使用范围保持最小。
- Android 微信 WebView 默认会在点按的控件上盖一层半透明蓝色高亮。`src/styles/base.css` 在 `page` 上把 `-webkit-tap-highlight-color` 设为透明（该属性可继承，自定义组件内同样生效）；按压反馈只用 `hover-class` 或组件自身样式，不要在局部重新打开系统高亮。
- 所有交互控件点击或触控后不得增加额外的 focus 边框、outline 或光圈，不得在共享样式中用 `:focus` 绘制外框。H5 键盘导航必须保留可见焦点，统一使用 `:focus-visible`（微信不支持该伪类，进入 WXSS 也不会生效）；样式作用于可见形状，不给透明的矩形触控区套框。不能通过删除常态描边、选中或对错边框实现此要求。
- 确需使用 `uni-button` 时，必须在 H5 与目标小程序端验证默认 `margin`、`padding`、`border`、`background`、`::after`、按压态和焦点态；不得把页面级边框覆盖当成修复错误组件语义的替代方案。
- 底部抽屉中的单行 Cell 默认固定为 56px 高；只有双行文案或复杂内容可以在对应页面规范中明确增高。Cell 一律使用 `view` 实现，内部与分割线保持直角，圆角只由外层分组容器裁切。
- 分组列表行（多行共用一个带圆角的分组容器、行间用分割线，如“我的”页系统设置与服务支持、抽屉 Cell、“我的档案”各行）的按压态只能是整行铺满的底色：分组底色为 `surface` 时用 `surface-muted`，分组为 `surface-muted` 时用 `surface-strong`；底色由分组容器的 `overflow: hidden` 和圆角裁切，行自身保持直角、不内缩。行没有自己的底色时也可以整行降低不透明度。分组行按下时不得缩放、位移或加阴影，也不得给按压底色另设圆角：行一缩小，底色就和分组边缘留出空隙、角对不上，看起来像另一层叠在卡片上。按压态用 `hover-class` 实现，宿主要求的 `button open-type` 行也一样，不依赖 `:active`。缩放按压只用于自带完整表面（底色或描边与圆角）的独立卡片、选项块和按钮，整块一起缩放。
- 共享抽屉手势只绑定顶部 44px 横条区域，不捕获正文或表单的触摸链。`BottomSheet.vue` 内的 `sheetDrag` 模块使用 WXS 要求的 ES5 语法，通过 `owner.getState()` 隔离组件实例；逐帧只更新 `transform` 与遮罩 `opacity`，不得逐帧调用 Vue／`setData`。布局与过渡接续只在起手时使用 WXS 的 `ComponentDescriptor.getComputedStyle`，不依赖浏览器全局 API。Vue 仅暴露一次关闭回调，使用展示序号与可取消计时器隔离旧回调，父组件拒绝关闭时复位；保存表单时通过 `dragDisabled` 禁止拖动关闭。面板本身拦截 `touchmove`（小程序编译为 `catchtouchmove`），正文使用 `scroll-view scroll-y` 并以 `max-height` 限高，背景页不随抽屉内滑动而滚动。进出场由 CSS keyframes 承担：面板从底部整体升起（320ms、`--ctxa-ease`）和降下（220ms、`cubic-bezier(0.4, 0, 1, 1)`），遮罩同步淡入淡出；✕、遮罩与父级关闭都先播放退场再卸载，拖动关闭由 WXS 以相同时长和曲线滑出后直接卸载，不重播退场。退场规则使用 `!important` 覆盖拖动留下的内联样式。遮罩在语义遮罩色之上叠加固定 24px 背景模糊，只过渡透明度；模糊以内联 `style` 同时写出 `-webkit-backdrop-filter` 与无前缀形式（样式表中的前缀写法会被压缩移除），不支持时退回纯遮罩色。WXS 模块使用 uni-app 的 `<script module="sheetDrag" lang="wxs">` 内联块（当前编译器只从此语法识别模板中的 WXS 函数），模板类型在 `src/types/wxs.d.ts` 明确声明。
- 抽屉变更必须运行 `pnpm verify:mp-output`：确认 WXML 包含实际 WXS 模块，横条事件直接指向 WXS 导出函数，配置变化与 Vue 关闭回调桥接齐全，并执行构建后的 WXS 手势探针。构建产物检查和 Node 探针不能替代微信真机手势验收。
- 触控区域不得小于 44×44px；视觉图标可以更小，但点击热区必须满足要求。
- 点击、拖拽和翻转使用稳定阈值；未达到阈值的手势必须回到原位。
- 微信小程序原生 `scroll-view` 同时承载滚动与轻触动作时，不得依赖父级 `tap` 冒泡，也不得假设可滚动区域一定派发 `tap`；轻触动作由直接绑定的 `touchstart / touchmove / touchend` 按位移阈值确认。`@touch*.stop` 会编译为 `catchtouch*` 并截断父层触摸链；`@tap.stop` 只作为 PC H5 鼠标单击回退，并通过短暂抑制窗口避免触摸端双翻。滚动与边界拖动继续由位移阈值区分，实际滚动不得提交轻触动作。
- PC H5 的卡片拖拽使用 H5 条件编译的 Pointer Events，只响应 `pointerType === 'mouse'`，并通过 pointer capture 保持移出卡片后的连续拖拽；微信 WXML 不得生成 `bindpointer*` / `catchpointer*`。鼠标拖拽复用触摸切词阈值和离场状态，交互控件本身不启动拖拽。
- 首页纵向滑动只改变当前选择，不自动进入题目，不修改完整学完数量。
- 词卡背面的 `cardReading` 必须来自当前 Release Item，与每道题自己的 question context 分离；不能通过题组共享 passage、词条覆盖数量或本地文案拼接生成，也不能显示未经授权的官方题目标识。
- 有序词义与唯一 cardReading 由同一 Release Item 一次提供。内容已随 Release 冻结，不得模拟加载、调用服务端 Agent 或记录生成事件。
- 单词题组允许中途返回；基础题组完成后获得稳定完成状态，追加题目不得使状态倒退。
- 异步操作期间禁用重复提交，并在相关控件附近显示加载或错误反馈。
- 账户身份卡点击后：已登录进入 `/pages/account/index`“我的档案”；未登录时微信小程序打开登录抽屉，H5 打开“登录 Contexta”抽屉并保留“QQ 授权登录”，明确登录后才能使用学习功能。QQ 登录后不提供同步二维码、微信绑定、账户合并或历史本地数据导入。“我的档案”的微信手机号行使用 `button open-type="getPhoneNumber"`，必须清除宿主按钮的 margin、圆角、行高与 `::after` 边框；昵称使用 `type="nickname"` 输入并以表单提交值为准；头像行使用 `button open-type="chooseAvatar"`，只在 `MP-WEIXIN` 编译，宿主按钮样式规则与手机号行相同。H5 QQ 授权失败仍回落到该页。二级页正文标题统一使用 `CtxaStatusTitle`。
- 微信昵称作为用户输入处理。`getPhoneNumber` 返回的一次性 code 只能交给服务端验证，客户端不得解析、记录或把它当作手机号保存；已有手机号切换复用同一入口并服从后端重新认证和唯一性规则。
- “系统设置”的主题切换只更新 `system / light / dark` 偏好；`system` 在 H5 监听 `matchMedia`，在微信小程序读取并订阅平台主题。组件只消费解析后的 Light / Dark 语义令牌，切换动画必须遵守减少动态效果设置。
- 默认发音通过 `CtxaActionSheet` 选择美式或英式；该偏好只决定单词正面单发音入口的默认音色，当前不得被描述为真实 TTS 或已接入生产音频。
- 清理缓存前使用确认弹窗，并在完成后刷新展示大小。禁止调用 `uni.clearStorageSync()`，也禁止把宿主全部 storage 大小显示为“缓存”；即使某个 `ctxa.cache.*` 条目删除失败，也必须保留其他业务命名空间并向用户给出可理解的结果反馈。
- 微信一级导航使用官方 `custom-tab-bar` 和 `switchTab`（选中弹跳与正文离场均结束后触发）；一级页不重复渲染 `CtxaBottomNav`。AppShell 统一预留 88px 与安全区。答题页使用共享 `CtxaFloatingDock`，通过 `useDockVisibility` 遵守浮层显隐。原生侧从生成的 `navigation.generated.js` 读取路由；Vue 通过 `config/navigation.ts` 隔离 JSON，避免共享块夹带页面注册。菜单忙碌、隐藏、切页防重和失败恢复需回归；四个一级页已接景深动画，原生底部渐隐模糊已接回，真机效果待验收。
- 微信栏 PNG 由 `pnpm icons:prepare` 从已安装的 Phosphor regular / fill 和 `theme.json` 生成；修改导航配色或图标时重新生成。图标必须随包提供，不能用网络图片。自定义栏的 WXSS 不跨原生组件边界读取 Vue 令牌，其 Light / Dark 色值须与 `theme.json` 和画布语义色保持同步。
- 2026-11-02 闪屏排查结束：用户在原生 TDesign 模板完成正反对照，微信浅色／小程序深色时闪白，微信深色／小程序浅色时闪黑。确认主题不一致是触发条件，不依赖 Contexta、uni-app 或景深动画；宿主底层机制未证实。保留用户手动主题选择与原有页面底色同步，撤销未奏效的透明画布、page-meta 原生窗口背景属性、对应断言和本轮临时诊断脚本，不以这些试验作为修复。旧诊断产物仍留在 dist/diagnostics，不参与发布构建。以下旧诊断步骤已结束，不再推进。
- 可交互元素必须提供平台支持的可访问语义；图标按钮必须有可访问名称。H5 保留可见焦点；当前阶段不为共享模板追加 Enter / Space 键盘监听，未来恢复键盘增强时必须按平台隔离。
- 原生纯色页排查包已由用户反馈仍闪屏，因此不重写 AppShell 或业务页来修复此问题。下一对照使用 `node scripts/prepare-fixed-tab-probe.mjs <已复现的原生页排查包目录>`：只将其中菜单的 WXML、WXSS 与生成配色替换为 `51839de` 的固定栏版本，逐文件确认其他文件不变，输出到 `dist/diagnostics/fixed-tab-pages-*`。固定栏若不闪，再隔离菜单几何与合成因素；若仍闪，则继续排查两个版本保留的共同因素。此结果不等于已证实组件框架或主题为根因。
- 用户确认固定栏原生页也闪，且快速切换较弱、停留后切换更明显。下一项通过 `node scripts/prepare-host-color-probe.mjs <已复现的固定栏包目录>` 仅删除四页 `onShow` 内的 `setNavigationBarColor` / `setBackgroundColor` 两次调用，输出独立 `dist/diagnostics/no-page-host-colors-*` 包；保留页面主题和菜单同步、App 启动时的宿主颜色设置以及其他所有文件。不改正式源码，不视为修复；按相同停留时长与主题真机比较后再判断逐页宿主颜色调用是否参与触发。
- 同一节点不得分别声明会编译为相同微信事件名的多个监听；生成后的 WXML 不得出现重复 `bind*` / `catch*` 属性。
- `prefers-reduced-motion` 开启时缩短或移除空间位移动画，但不能省略最终状态反馈。
- `CtxaBuddy` 的动作全部是 scoped CSS 关键帧类，由计时器切换；不使用浏览器 `requestAnimationFrame`、DOM 或内联 SVG。关键帧按浏览器原型 [buddy/tapir-companion/buddies.js](https://github.com/Olsondy/contexta-resources/blob/main/assets/client/prototypes/buddy/tapir-companion/buddies.js) 调好的弹簧曲线采样。重播同一动作时先清除类名、间隔一帧后再添加。变换统一以底边为支点，完整写在 scoped CSS 中，不用 UnoCSS 变换工具类。图层是全画布图片，双手位移使用百分比即相对画布。
- 每日目标只由 `CtxaDailyGoal`（答题页圆环）、`CtxaGoalInfoDialog`（答题页只读弹窗）、`CtxaDailyGoalSheet`（抽屉，只在“今日”页使用）和共享的 `CtxaGoalRing` 呈现，保存经 `useDailyGoalEditor` 调用学习 facade；页面不得另写目标表单或圆环。需要沿自定义曲线逐帧绘制时给 `CtxaGoalRing` 传 `instant` 并由调用方驱动 `ratio`，不要叠加圆环自身的过渡。ADR 0025 把圆环描述为 SVG，但 WXML 不能内联 SVG，`CtxaGoalRing` 因此用两个裁切的半圆边框按比例旋转绘制，颜色全部来自主题令牌，同一几何在小程序与 H5 一致；进度为 0 或不足一半时隐藏停放的半弧，避免裁切边出现细线。圆环没有圆头端点。新增形态继续复用该组件，并在微信真机确认弧线接缝与过渡。
- 伙伴入场只存在于 `CtxaBuddyPeek`；`CtxaBuddy` 只负责待机、轻点和供入场调用的单项动作（看向、耳朵、眼镜、挥手、单眼眨），不得再加入场动画。入场是 ADR 0040 的四帧扒墙探头：姿态几何只来自清单 `entrance`（`hidden`／`crown`／`bob`／`split`／`overshoot`／`settle`／`rest`／`out`、`grip`、`wave`、`arcs`），由 `domain/buddy/motion.ts` 的 `resolveBuddyWallPeekLayout` 换算为画布百分比与角度的 CSS 变量，`@keyframes ctxa-buddy-wall-peek-enter`／`-exit` 读取；Client 不重算或调参。节拍由同文件的 `buddyWallPeekCues` 给出（总长 `BUDDY_WALL_PEEK_MS` 3000ms，退场 `BUDDY_PEEK_EXIT_MS` 700ms），关键帧百分比必须与之一致。只动 `transform` 与 `opacity`，不得使用 Web Animations API、内联 SVG 动画、`filter` 或 `drop-shadow`。姿态层必须在 `CtxaBuddy` 之外（其 `overflow: hidden` 按画布裁切），扒墙爪子与动感弧线是姿态层或动作层里的并列节点。若某端不支持关键帧内的 `var()`（尤其是 `rotate(var())`），姿态层的底层静止变换保持第 3 帧；低端 Android 真机若确认失效，退回为每只伙伴生成固定关键帧。`overlay` 浮层以 `position: fixed` 加左右 0、`mx-auto` 与 `max-w-[440px]` 居中，不依赖 `inset`；条带自身的 `translateZ(0)` 只用于隔离 iOS 圆角漏边，调用方不得把浮层放进带 `transform` 或动画位移的祖先（如页面进入动画容器）内，否则浮层会相对该祖先定位。
- 答题页达标探头使用 `CtxaBuddyPeek` 的 `overlay` 与 `leaveAfter`（`GOAL_MOMENT_STAY_MS`），`overlay-bottom` 取页面级变量 `--session-dock-top`（操作区 1px 上边、15px + 52px 按钮 + 5px 内边距与安全区；H5 宽屏另加 20px），修改操作区尺寸时必须同步该变量。探头与话语层放在 `.session-page` 根下，不得放进带 `ctxa-page-enter` 动画的题目容器；话语在探头 `shown` 后才挂载，时间轴与探头一致。
- 伙伴页网格只用 `CtxaBuddyThumb` 静态叠放图层，不在网格中挂载 `CtxaBuddy` 或 `CtxaBuddyPeek`；缩略图用 `padding-bottom: 100%` 保持正方形，不依赖 `aspect-ratio`。网格列数由 `domain/buddy/page.ts` 按 `uni.getWindowInfo().windowWidth`（H5 以 440px 舞台为上限）计算后写入 `grid-template-columns`，不依赖 `auto-fill` / `minmax()` 自适应。舞台按钮文案、缩略图状态与“还差 N 积分”判断也集中在该文件。余额滚动使用 `composables/useCountUp`（计时器驱动，不依赖浏览器帧 API，时长 460ms）。
- 伙伴图层以网络 SVG 作为 `<image>` 来源，这是项目首次使用网络 SVG；接入页面后必须在微信真机确认渲染（含手部、眼镜与剪影图层），不满足时与服务端改用 WebP 图层，而不是在 Client 端改画。

## 自动化验证

提交前运行并修复所有失败：

```bash
pnpm lint
pnpm type-check
pnpm test
pnpm build
```

涉及共享 UI 时额外运行：

```bash
pnpm build:mp-weixin:production
```

并检查受影响的 `dist/build/mp-weixin-production/**/*.wxml` 与 `*.wxss`：不得出现重复事件属性、已知不支持的选择器、关键样式丢失或只存在于 H5 的核心尺寸逻辑。领域状态转换和 fixture 内容解析由 Vitest 覆盖。组件和页面变更至少验证默认流程、对应单词路由、异常状态和减少动态效果模式。

## 视觉验收

- 先用微信开发者工具完成构建与辅助排查，再以微信真机检查目标页面，最后检查 375×812 与 390×844 移动 H5 视口。
- 确认无横向滚动、内容未被固定导航遮挡，安全区和底部操作区可用。
- 检查 320–440px 宽度下顶部 `Contexta` 几何居中、小程序胶囊区无业务内容，以及底部四项导航不遮挡页面操作。
- 检查首页 `完整学完`、题组状态和语境练习页题号没有混淆。
- 检查高 / 中 / 低学习优先级从当前词本方向对应的服务端字段取得，文字、分段和颜色同步变化；不得称为官方频率或语料统计。
- 使用三个测试词分别检查未开始、学习中和已完成入口状态。
- 检查“我的”页账户身份卡在 preset 头像、服务端默认昵称、未绑定手机号和已绑定掩码手机号四种数据状态下不抖动、不溢出；H5 未登录抽屉显示必须登录的说明和 QQ 授权按钮，不渲染手机号、同步二维码或账户合并入口。
- 在微信开发者工具与真机分别检查昵称和手机号按钮的开放能力声明、授权拒绝、能力不可用、提交中、成功和失败状态；不得仅凭 fixture 成功替代微信真机验收。未绑定时按钮显示“绑定手机号”，已绑定时显示“切换手机号”；头像显示当前账户返回的 preset 或自定义头像；头像行另需真机检查三种选图来源、未通过检测时无回调、上传中、成功与各失败提示，以及 `uploadFile` 合法域名。
- 检查当前词本主卡与全部词库统计卡是两个间距 20px 的同级 `surface`：前者包含 64×80px 词本封面、单行“查看词本”遮罩、`x / y` 进度、主题色进度条和 Hugeicons `study-desk` 主按钮；后者明确标注“全部词库”，不显示雅思/托福等词本分组标题，只展示跨词库近 7 天总数与 7 个精确数字柱。切换当前词本不得改变全词库统计范围。
- 分别验证 System、Light、Dark 三种主题偏好；System 模式下修改 H5 操作系统配色及微信小程序平台主题后应实时解析，手动 Light / Dark 不应被系统变化覆盖。两套解析主题均需检查文字、图标、边框、焦点和状态色对比，以及切换过程和减少动态效果模式。
- 检查默认发音 action sheet 的当前值、选择、取消和重启恢复；确认它只改变默认音色偏好，不伪造播放成功状态。
- 检查缓存为 `0 B`、存在多个 `ctxa.cache.*` 条目、部分删除失败三种状态；清理后账户会话、学习事实、`ctxa.preferences.v1`、安装标识和幂等键必须保持不变。
- 检查触控目标、键盘焦点、16px 正文、颜色对比和非颜色状态线索。
- 检查长单词在 11、13、16、20 字符档位的正反面字号适配，并确认 320–440px 移动端宽度内无横向溢出。
- 检查背面英式与美式音标保持英音在前且在 375×812、390×844 视口同一行展示，各自发音触控区至少 44px；原生按钮的默认边框与伪元素必须被重置，微信真机和移动 Safari 不得在透明圆形发音按钮两侧出现残留边缘线；同时检查 1–2 项词性释义、题组对应阅读来源与中文译文。
- 检查词卡背面只展示有序词义和唯一 cardReading；不渲染未进入 Client Content v1 的相关词汇或按词义例句入口，也不发起独立内容请求。
- 检查 320×700、375×812 与 390×844 视口不出现页面或词卡横向溢出；相关词汇必须完整可见，中英阅读超出可用高度时必须通过 `scroll-view` 显示滚动条并可滚到全文。阅读未溢出时直接保留纵向换词手势；阅读溢出时，从顶部继续下拉或从底部继续上推必须平滑交给词卡。只有一个单词时仍应跟手并在越界后提示。
- 检查内容岛翻转不带动顶部状态或底部操作区翻转。
- 检查内容岛滑动时外层框架与底部操作位置稳定，卡片底部持续显示两层堆叠关系。
- 检查切词未达阈值时外围数据不更新，切词确认后收藏状态与语境练习入口同步到新单词。
- 检查新增或已迁移页面的舞台与外壳立即稳定呈现，首屏只有最多三个逻辑分组以 6px、600ms `ease` 和 90ms stagger 按阅读顺序进入；局部状态变化不得重播整页动效。
- 检查普通动态与 `prefers-reduced-motion` 两种模式。
- 检查 Light / Dark 令牌在 `CtxaAppShell`、共享 Header、Button、BottomNav、BottomSheet 及页面 slot 内容中均可用，不能只检查 `page` 背景。
- 检查关键封面、卡片、swiper、scroll-view 和固定操作区在禁用 H5 专属增强后仍有稳定尺寸并可完整操作。
- 检查生成 WXML 的每个节点没有重复 `bind*` / `catch*` 事件属性。

当前迁移状态：微信真机显示现有页面整体样式与 H5 差异很小，开发者工具模拟器中的词库封面消失和大范围布局失真未在真机复现，因此不作为已确认生产缺陷。首页通过移除子控件对 `touchstart` / `touchend` 的拦截恢复了按钮触控，当前生成 WXML 也已消除重复键盘事件；两项问题已解决。真机触控持续回归和生成 WXML 事件扫描仍是永久规则；其他样式、令牌、高级 CSS 与字体问题只在真机可复现时修复。

## Figma 回捕

1. 在 390×844 和 375×812 视口完成视觉检查。
2. 保留语义化组件边界和设计令牌。
3. 回捕前关闭开发工具覆盖层。
4. 使用 `generate_figma_design` 捕获运行中的 H5 页面；H5 回捕只是设计采集通道，不能替代微信小程序运行时验收。
5. 捕获到现有 Figma 文件，再整理组件命名、关键状态和可编辑结构。

## 文档同步

- 全局视觉目标、令牌、字体、形状或组件哲学变化时，更新根目录 `DESIGN.md`。
- 页面、组件、状态或交互结果变化时，更新 `UI_DESIGN.md`。
- 目录职责、实现约束、验证命令或 Figma 流程变化时，更新 `ENGINEERING_RULES.md`。
- 产品范围、学习单位或完成规则变化时，同时更新 `PRODUCT.md` 和对应产品文档。

### 微信自定义底部导航回归

- `pnpm build` 明确构建微信小程序，与当前唯一发布渠道一致，不依赖 unh 的 H5 默认值。H5 回归只使用显式的 `pnpm build:h5`。
- 主工作目录禁止直接运行任何 H5 编译器，包括没有微信开发服务运行时；禁止用切换输出目录、构建后还原配置或手工添加隔离标记绕过限制。`vite.config.ts` 在生成配置的插件运行前调用 `scripts/h5-isolation.mjs` 拦截非隔离 H5（含 SSR）。
- H5 仅通过 `pnpm build:h5` / `pnpm dev:h5` 运行：`scripts/run-isolated-h5.mjs` 复制当前源码、未提交文件和环境文件到系统临时目录（不含 `.local/` 私有字体原档），共享依赖但不共享源码和生成配置；输入和输出目录强制指向临时副本。构建成功且产物存在后，只复制 H5 产物回 `dist/build/h5`，退出时清理副本。H5 开发也是启动时快照，主目录后续修改需重启 H5 命令。`pnpm dev` 默认启动微信小程序。
- H5 回归前后核对主目录 `src/pages.json`、`src/manifest.json` 和已有的 `dist/dev/mp-weixin/app.json` / `dist/build/mp-weixin-production/app.json` 内容不变。禁止同一目录的不同平台编译器并行。误覆盖后先恢复微信配置；必要时重启微信开发服务。恢复后必须检查开发目录 `tabBar.custom: true`、收藏／练习／目标／我的四个入口及自定义栏资源，并触发一次页面热更新再次检查；只检查生产目录或退出码不足以证明恢复。
- `pnpm verify:mp-output` 检查 production 包，staging 包加 `--env staging`；两个打包命令结束时都会自动运行对应检查。开发目录用 `node scripts/check-mp-generated-output.mjs dist/dev/mp-weixin` 检查。检查包括三个原生 Tab 页面、两套主题的本地图标和 AppShell 内容 slot，以及在缺少全局 `URL` 的环境中加载产物的账户配置模块；环境检查执行真实生成的配置与 adapter，仅替换微信宿主 API：上传构建验证 `develop` / `trial` 访问打包命令选定的接口、`release` 访问 production、未知环境拒绝初始化；本地开发产物验证始终使用 `.env.development.local` 的 `VITE_API_BASE_URL` 且不读取微信环境。产物完整后再进行真机预览。
- `scripts/check-mp-generated-output.mjs` 按字符串断言生成产物。重构其断言覆盖的页面、组件或文案（入口协调、版本与备案、AppShell、抽屉等）时，必须在同一提交里同步更新断言并本地运行 `pnpm verify:mp-output`；断言应检查约定本身（谁调用、不出现什么），不绑定某个页面的具体实现位置。CI 的 `Check` 工作流以该检查为最后一步，不能以“已知失败”长期带红合并。
- 自定义栏 `getTabBar().update` 的同步异常必须被隔离，不能从页面 mounted / onShow 冒出并阻断页面渲染；组件启动时也需从当前路由和持久化主题恢复初始状态。
- 真机检查每次冷启动时首个页面都播放两行品牌开场：`Contexta` 先上移渐显，“语境自修”稍后进入；退场先轻微向左，再以可辨的节奏向右滑出并淡去，盖层最后退场，不出现镂空或旧 Canvas 画面。分别检查 System / Light / Dark 的开场与页面同色系、播放中不跳色；同一进程内连续切换三个 Tab、短暂切到后台再回来和返回首页时不重播。同时检查账户抽屉和嵌套确认框、关闭浮层后恢复及非 Tab 页返回。
- 检查首页词卡可用高度、收藏与我的页面末尾、底部安全区；不能重复扣除自定义栏高度。重点检查 Light / Dark 下栏面与安全区连续、图文居中、三个触控项以及浮层期间栏的显隐。
- 本次替换仍需微信真机验收残余闪屏及浮层引发的视口变化。

## 服务不可用与登录恢复验收

- 静态与测试检查：首次隐私未授权不调用 code 或服务端登录；拒绝授权不产生会话；连续页面显示共享登录请求，30 秒内自动失败重试节制，手动重试可立即执行。
- 四页验证：服务关闭首次进入时保留页面外壳和本机设置，无访客账户、mock 内容和伪造零值；有真实数据后关闭服务时保留内容，无常驻刷新失败条；词本保存失败保留当前状态。
- 未登录入口检查：四个内容页面只保留“我的”顶部微信登录入口；学习、收藏和词本没有登录按钮，“我的”进度和统计是中性占位，不显示登录按钮或红色错误。顶部入口打开当前页登录抽屉，协议始终可见且不默认勾选；必要授权使用原生 `agreePrivacyAuthorization` 事件后进入登录，不由普通 tap 提前请求 code，平台已授权时也必须完成本次可见勾选。fixture 不跳过宿主隐私状态和界面。失败保留抽屉和勾选，成功刷新当前页。长期协议入口属于帮助分组，账户管理页没有页底隐私链接。
- 账户操作检查：“我的”不再显示账户操作区；退出、注销与撤销只在“我的档案”的账户操作组中出现，未登录不渲染。注销等待期显示状态与撤销入口；撤销成功必须同步把当前账户状态恢复为 active。退出成功后返回“我的”。昵称与手机号在“我的档案”中维护。
- 服务支持检查：“联系客服”必须使用微信原生 `button open-type="contact"`；“内容说明”在当前页打开可滚动底部抽屉，文案以英语词汇与语境学习为产品范围，考试名称只表示备考方向；“隐私保护指引”是该抽屉底部、运营信息组下方的下划线文字链接，继续调用微信宿主协议。页面最底部以两行淡色文字显示主体名称，以及版本号与小程序备案号；真机滚动到底时两行都必须完整位于自定义底部导航上方。
- 分接口验证：收藏或统计不可用时学习和词本仍可加载；统计刷新不清空旧结果；退出/过期/账户切换清除旧账户事实且晚到请求不得回填。
- 空词库验证：`wordbooksReady=true` 但列表为空时，学习页和“我的”不得把它误判为首次选词，也不得跳转到词库页；词库页的成功空结果保留原有顶部上下文、封面舞台与底部信息区，中部以同尺寸封面占位说明暂无可用词库，底部保留次级重新载入。只有列表至少包含一个可选词库且当前词库为空时才进入首次选择，并使用保留返回栈的普通页面跳转，确保用户可以返回原一级页面。
- 微信真机人工验收：首次登录抽屉、未勾选按钮禁用、打开协议并返回、原生隐私同意事件、取消后四页浏览、登录失败保留输入并重试、同意后不重复弹官方确认、已授权不重复勾选、成功在当前页刷新、连续切页、回前台恢复、服务重新启动后加载、明确退出不自动登录。收藏未登录无大块列表卡片、标签解释或本地收藏提示。微信后台指引必须与实际个人信息处理一致。
- 自动构建和协议测试不能代替真实服务、微信后台配置及真机授权/触控验收；未完成时明确标记未验证。

### 完成弹窗真机回归

- 气泡尾巴采用外描边、内填色两层边框三角形，内层向上覆盖主体底部接缝，使用局部 scoped CSS；避免完整菱形叠在框上，也不依赖 transform 组合变量。已确认真机旧版有方块与菱形接缝问题；三角形修正仍需真机复验。

- 检查练习时间在后台、请求等待和完成后冻结；气泡尖角左右指向伙伴，素材失败时隐藏。双按钮等宽，按最新状态进入复习／再练，勋章先于导航完成；失败可重试、连点只进入一次、账户切换阻断导航。布局优先 UnoCSS，复杂气泡几何使用 scoped CSS。

- 最后一题处理完后打开学习收获：原题保留在背景，遮罩与卡片拖动不带动背景；关闭后译文与解析可回看，重开静态显示，退出恢复到学习首页。
- 检查浅色/深色与 320–440px 宽度、长单词、未知或零奖励隐藏，只有正值才显示、review 不显示首次积分；XP / 积分位于伙伴旁，无伙伴或素材失败时居中，不显示完成章与状态文字。
- 检查 620ms 完成卡上移旋转落定、彩屑从顶部飘落并在弹窗底缘前消失，伙伴自然角、触头/身体互动、无伙伴和素材失败时的布局；最终题达标时不叠加第二位伙伴。检查后台恢复和减少动态效果，不重播庆祝。
- 轻提示统一调用 `@/services/toast` 的 `showToast(text, tone?, duration?)`，由 `CtxaAppShell` 内的 `CtxaToast` 呈现；页面、组件和 composable 不再调用 `uni.showToast`。提示状态是全局单槽：新提示替换当前提示而不排队，路由切换后由新页面的外壳继续显示。`tone` 为 `plain`（无图标）、`success` 或 `error`（带图标，颜色之外另有形状线索）；默认停留 2200ms。提示位于品牌栏下方、不拦截触摸，层级固定为 底部导航 40 < 底部抽屉 50 < 居中弹窗 60 < 轻提示 70 < 品牌开场 1000，新增浮层不得打乱这一顺序。自绘提示无法覆盖全屏原生组件，引入此类组件前需重新评估。
- 居中弹窗统一建在 `CtxaDialog` 外壳上：外壳提供遮罩、面板、右上角关闭控件、进场动画、H5 焦点恢复与键盘循环，内容由默认 slot 承载。`CtxaConfirmDialog` 只用于“取消 / 确认”的决定，始终是两个按钮，不作单按钮提示框使用（无需决定的告知改用轻提示）；内容展示类弹窗（如 `CtxaSessionCompletionDialog`、`CtxaPracticeDialog`、`CtxaWordbookDetailDialog`）直接使用 `CtxaDialog`，不借用确认框。内容展示类弹窗的标题统一用外壳的 `heading`（23px 粗体，左上）与可选的 `subheading`（14px 次级色，或用 `#subheading` 具名 slot 放状态圆点等自定义内容），不在各弹窗里各自排版标题；以图片或单词为主体的弹窗（词本详情、题组完成）和确认弹窗不使用。外壳另有两个可选形态：`flush` 去掉面板内边距，供封面等贴边内容使用；`close-tone="on-image"` 把关闭控件画在深色圆底上，保证在任意图片上可见，触控区域仍为 44×44px。外壳以 220ms 进场、180ms 退场（面板淡出并轻微下沉缩小，遮罩同步淡出），关闭后先播放退场再卸载；遮罩与底部抽屉一致，在语义遮罩色之上叠加固定 24px 背景模糊并只过渡透明度。页面在关闭时常会清空文案，`CtxaConfirmDialog` 保留最后一次打开时的文案直到退场结束。构建检查 slot、主题作用域和重复事件，仍需微信真机确认。

一级页景深动画集中于 `styles/page-motion.ts` 和 UnoCSS rules/preflight/safelist，页面只能声明类和分组编号。原生 `beforeSwitch` 回调报告正文离场完成并返回取消函数；菜单用 slideDone/exitDone 汇合，不重复发起导航。浮层隐藏或导航失败必须取消退出并恢复正文，onHide/onUnmounted 清理生命周期。构建检查四页 page-meta 首节点、全局关键帧、动态类以及无旧 data-animation-controller；不把静态检查等同于真机动画验收。

入场结束后的可见状态使用 `.ctxa-page-motion.ctxa-motion-idle`，必须在 CSS 级联中覆盖基础隐藏态。不得依赖 UnoCSS 单类规则的生成顺序：图片的 `opacity-100` 可能与 `ctxa-motion-idle` 合并并移到基础规则之前，导致入场后四个菜单整页透明。`test/page-motion-css.test.mjs` 用实际 UnoCSS 配置覆盖有／无图片透明度工具类；生成物检查通过 `scripts/check-page-motion-css.mjs` 核对开发与生产 WXSS 的首次／再次入场终态，不能仅检查类名存在或 composable 的 phase 值。2026-11-06，用户确认此次四个一级菜单入场后内容消失的修复已通过微信真机验收。

微信每个缓存 Tab 页各有原生菜单实例。滑块开始移动时即给其他实例预置目标选中位置，并在 switchTab 前再次确认；缓存实例不播放这次滑动，page show 时按实际路由无动画校正，detached 时移出同步集合。否则缓存页可能先露出上次离开时的选中位置，再被 Vue 同步纠正，形成目标→旧位置→目标的短暂回弹。多实例回归覆盖切页前目标定位、失败恢复与卸载清理；2026-11-02 用户真机验证通过，切换菜单不再出现选中滑块回弹。

四个一级页允许按卡片或收藏行细分景深错位，编号统一封顶 7，不嵌套 ctxa-motion-layer。学习页须以独立容器承载词卡入场，不能覆盖词卡翻面与滑动的 transform；收藏异步刷新不重播整页，长列表不继续增加延迟。今日页问答跳转通过 leave 桥接，沿用失败恢复、防重与隐藏取消规则。

顶部渐隐复用 tokens.css 的 header-surface/header-blur 与 fade-mask；底部衬底为四层渐进模糊（各层 blur 与遮罩写在 custom-tab-bar/index.wxss 与 FloatingDock，两处保持一致）加 header-surface／sheet-veil 着色渐变，原生底栏必须由 prepare-theme 生成实际 Light/Dark 色值，不能跨组件读取 Vue token。CSS 提供普通渐变底色作为基线，mask/backdrop-filter 仅作增强。不得改动 usePageCanvas、page-meta、底色生成规则或菜单／景深时序来实现衬底。验证两主题生成物、原生 backdrop 非交互层级以及 Header 和任务栏滚动态，最终视觉以微信真机为准。

答题页 `CtxaFloatingDock` 保持在 `AppShell` 内，沿用其主题与浮层显隐管理。显隐状态命名为 `dockHidden`；避免模板表达式 `!hidden` 被当前 UnoCSS 小程序转换器识别为 important 样式类并替换成未定义的 `_a_hidden`。生成物检查拒绝该错误引用；真机需确认正常答题时显示、浮层打开时隐藏、关闭后恢复。

菜单内人物入口使用 `left: 50%`、`margin-left: -24px`、`top: -8px` 的 48×48px 热区，内部图片为 44px；原生菜单和 FloatingDock 一致。不要依赖 `translate-x` 工具类，其复合 transform 在缺少 `--un-translate-y/z` 等默认变量的微信产物中会整条失效。人物入口使用 1px `ctxa-line` 常态边框与 `box-sizing: border-box`，保持 48px 外尺寸；原生边框色由 `prepare-theme` 按主题生成。人物无独立底色、阴影及径向渐变模糊，整体底部衬底继续由既有规则提供。生成物核对两套尺寸和无残留头像衬底，真机检查两方向换栏、两侧选中块与人物间距及深浅主题。

中央曲线为 112×15px 的非交互图片，top -14px，与栏体重叠 1px；由 prepare-theme 从 surface 令牌生成三倍分辨率的 dock-crest-light/dark.png，禁止手改生成图片。选中滑块保留原有等分宽度和 transform 位移，内部 highlight 左右内收 4px、top 4px、高 40px，避免改变选中目标与事件时序。验证两主题曲线资产随包、无续做和答题操作模式不显示隆起、两侧选中状态与 320–440px 布局。
