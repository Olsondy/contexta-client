# 前端架构

## 技术栈

- uni-app + Vue 3 + TypeScript
- Vite 与 uni-helper Vitesse 脚手架
- UnoCSS 与 Iconify；默认使用 Hugeicons，底部一级导航与收藏心形使用 Phosphor regular / fill 状态对
- Wot Design Uni 作为已接入但默认不启用的可选组件库
- Vitest 领域、repository、store 与基础服务测试

Wot Design Uni 只提供后续可能需要的通用组件能力。除非当前任务收到用户明确指示，否则不得在页面或产品组件中使用 `wd-*` 组件、组合式函数或样式，也不得用它替换现有 `Ctxa*` 产品组件。

Vite 已配置 `WotResolver` 以支持后续按需解析。当前不在 `tsconfig.json` 中加载 `wot-design-uni/global`：该全量声明会把未使用的组件源码带入 `vue-tsc`，与现有 uni-app 类型产生上游冲突。显式启用具体组件时，应同时验证该组件的类型检查，不得通过放宽项目级 TypeScript 规则掩盖问题。

## 目录职责

```text
resources/
└── icons/              固定版本的 Hugeicons 图标源文件（Tab 栏 PNG 由此生成）
src/
├── api/                 基于 uni.request 的请求、鉴权头与协议错误
├── adapters/            微信登录等平台能力
├── components/ctxa/    产品级 UI 组件
├── custom-tab-bar/      微信官方自定义一级导航（原生 WXML/WXSS）
├── composables/         页面可复用状态编排
├── config/              fixture / remote 模式与公开运行配置
├── data/learning/       学习 repository、fixture、本地持久化与远程映射
├── data/buddy/          伙伴目录、账户资产 facade、素材清单缓存与 Mock 数据
├── domain/              与框架无关的业务转换
├── pages/               文件路由与页面编排
├── repositories/        账户 repository 接口及 fixture / remote 实现
├── services/            账户会话持久化等跨页面基础服务
├── stores/              账户等应用级状态编排
├── static/font-licenses/ 随 H5 与小程序产物复制的字体授权通知
├── static/fixtures/     Mock 模式使用的离线伙伴素材（Timi 基础形态、Dalmatian street-cool 形态）
├── styles/              全局令牌与基础样式
└── types/               领域类型
```

### 页面职责

新增、删除页面或改变页面职责时同步本节，每页一句，只写职责。

`/pages/index` 学习根页，`/pages/session/index` 当前词本的语境练习，`/pages/saved/index` 收藏，`/pages/today/index` 今日（今日练习与每日目标设置），`/pages/profile/index` 我的，`/pages/wordbooks/index` 词库选择，`/pages/account/index` 我的档案（账户资料与账户操作，H5 QQ 授权失败回落页），`/pages/buddies/index` 伙伴领取、兑换与切换，`/pages/onboarding/index` 首次引导（每日目标 → 伙伴，之后进入首次词本页或返回原页），`/pages/agreement/index` 用户服务协议（正文由服务端下发，入口在“关于 Contexta”抽屉、登录抽屉和同意弹窗；同意弹窗未确认时也可阅读），`/pages/badges/index` 我的勋章（从昵称区域的勋章数量入口进入），`/pages/challenge/index` 单题挑战（朋友打开分享卡片后作答一道题，再去学这本词本）。收藏、学习、今日、我的四个一级根页面在微信小程序使用微信官方 `custom-tab-bar`，并通过 `switchTab` 切换；H5 保留自绘底部导航和现有根页面路由。

## 品牌官网

品牌官网位于独立仓库 [contexta-site](https://github.com/Olsondy/contexta-site)，不属于本仓库，也不参与 uni-app 编译。

## 主题颜色边界

H5 与微信编译器会生成不同的 `src/pages.json` / `src/manifest.json`，因此主工作目录仅运行微信编译器。H5 命令由 `scripts/run-isolated-h5.mjs` 在临时源码快照中执行，Vite 配置入口通过 `scripts/h5-isolation.mjs` 拦截直接 H5 调用；只共享依赖，H5 构建结束仅回传 H5 产物。隔离与恢复检查见 [UI 工程规则](../design/ENGINEERING_RULES.md#微信自定义底部导航回归)。

`src/styles/tokens.css` 是颜色编辑源；`scripts/prepare-theme.mjs` 解析两套主题与语义别名，生成 `src/theme.json`、原生导航 `theme.generated.wxss`、本地导航 PNG 和 `src/uni.scss` 默认颜色区。开发与构建先同步，`pnpm theme:check` 检查生成物漂移。Vue UI 继续消费 CSS token；`adapters/theme.ts` 读取生成色表同步微信宿主，并给品牌开场提供一次性配色快照。设备主题偏好及持久化仍属于 `stores/preferences.ts`，不进入账户或学习数据边界。

## 状态边界

`domain/session.ts` 作为纯 reducer 描述题组允许的状态转换，`domain/wordbooks.ts` 保留 Mock 模式的雅思 / 托福词本定义，并提供通用词本展示函数。正式词本列表、名称、封面和学习用途来自远端 repository，不由本地定义决定。运行页面的会话、当前词本、进度、收藏和统计统一通过 `data/learning` facade。账户状态由 `stores/account.ts` 编排；设备主题与默认发音由 `stores/preferences.ts` 编排；页面只处理视觉呈现、路由、输入和浮层开关。

异步呈现遵守 [UI 加载标准](../design/UI_DESIGN.md#异步页面与资源加载标准)。`useAccountResource` 是页面级的独立资源等待编排：同资源去重、同身份保留确认结果、身份变化立即清除并拒绝旧响应，不持久化或替代 facade。今日页将账户与日切换版本作为展示身份，响应日期决定事实归属；收藏页另外区分收藏事实与词条内容的到达，不把尚未完成的词条请求判为不可用。`useImageResource` 按源与尝试隔离原生图片事件，`CtxaResourceImage` 负责固定图框内的交接与恢复；伙伴素材按资源独立提交，未变形态保留播放器承载，图片就绪不改变领域事实或触发奖励。

## 数据边界

[ADR 0027](../decisions/0027-treat-release-audio-as-optional-learning-content.md) 定义音频为可选内容。领域模型保留两种口音、词卡阅读与题目语境的冻结音频 ID；缺音频不影响练习。有音频时通过账户 transport 取得短期播放地址，使用平台播放器播放；地址不持久化，切换内容、账户或离开页面时停止。真实服务和微信真机播放验收待完成。

用于自动化测试和本地故障复现的 fixture 词条、题组元数据与题目内容集中定义在 `domain/learning-content.ts`，保持确定、可离线和可测试。正式运行页面通过 `data/learning` repository / facade 读取服务端 Active Release 中带 `releaseId` 的冻结内容。独立服务端代码不进入本仓库；正式 OpenAPI、跨边界 fixture、来源 commit 与 hash 锁定在 `contracts/server/`。

客户端通过 repository 隔离数据来源，不让页面直接依赖网络返回结构：

- `fixture` adapter 提供确定、可离线和可测试的数据，用于自动化测试、UI 测试与显式的本地故障复现；账户实现位于 `repositories/account.ts`，学习实现集中在 `data/learning/`；
- `VITE_MOCK_PROVIDER_ENABLED=true` 时统一选择本地 Mock 数据源；关闭时切换 remote adapter，微信按下节的双地址配置选择，H5 要求配置 `VITE_API_BASE_URL`。启用状态只在共享 Header 显示 `MOCK` 环境标识，不进入词卡、练习、收藏或其他内容区；
- `account-runtime.ts` 在应用模块加载时校验配置；API 地址校验使用纯字符串逻辑，不依赖微信运行时可能缺少的全局 `URL` 构造器。remote 配置错误仍显式拒绝，不自动降级为 fixture。
- H5 与微信小程序都必须建立正式账户会话后才能绑定学习数据源；remote 模式未登录时使用拒绝访问的空 repository，不读取历史本地学习事实，也不创建服务端匿名账户；
- `remote` adapter 负责真实 HTTP 请求、鉴权、DTO 校验与领域映射；通用请求集中在 `api/request.ts`；
- 两种 adapter 实现同一组领域接口，切换数据源不改变页面、组件或纯 reducer；
- fixture 不是产品功能或生产事实来源，生产与预发布必须使用 remote adapter；
- 正式路径与字段由 [锁定的 Server Client API](api-contract-placeholder.md) 生成；协议变化只更新锁定产物、生成类型和 mapping，不把 DTO 扩散到业务代码。
- Client repository 只读取 Active Release 中的冻结学习内容，不暴露内容生成命令、Prompt、Provider/模型、Generation Run、token、费用或供应商错误；
- 正确答案、固定解析和易混词辨析都是内容 DTO 的确定性字段。页面和状态机不得在作答后调用模型或把 Provider 故障映射为学习状态；
- Client 保留可空的冻结音频资产引用，不提交任意文本或直接调用 TTS Provider。真实播放器留作独立接入，届时只播放当前 Release Item 或 Session 的冻结音频。

### 微信打包与发布

打包命令决定小程序连接的接口和输出目录，构建后自动检查生成产物，并打印上传时应填写的版本号（取自 `package.json`，与小程序内显示的一致）。两个目录互不覆盖，在微信开发者工具中分别导入：

| 命令 | 输出目录 | 开发版 / 体验版 | 正式版 | 用途 |
| --- | --- | --- | --- | --- |
| `pnpm dev:mp-weixin` | `dist/dev/mp-weixin` | `.env.development.local` 的 `VITE_API_BASE_URL` | — | 本地联调 |
| `pnpm build:mp-weixin:staging` | `dist/build/mp-weixin-staging` | `https://api-staging.mycontexta.com` | `https://api.mycontexta.com` | 体验版测试 |
| `pnpm build:mp-weixin:production`（同 `pnpm build`） | `dist/build/mp-weixin-production` | `https://api.mycontexta.com` | `https://api.mycontexta.com` | 真机验证 production、提交审核和发布 |

地址来自 `.env.staging` 或 `.env.production` 的 `VITE_API_BASE_URL`。正式版始终使用 `VITE_API_BASE_URL_PRODUCTION`：`adapters/wechat-environment.ts` 读取 `wx.getAccountInfoSync().miniProgram.envVersion`，`config/account-runtime.ts` 在模块初始化时选择并冻结地址，误发布 staging 包也不会让用户连到 staging。两个地址必须齐全且使用 HTTPS；无法读取或识别微信环境时停止初始化，不回退到另一环境或 Mock。本地开发不读取微信环境，缺少地址时拒绝启动，不默认为 staging。账户、上传、学习、伙伴等所有认证请求共享同一配置与会话边界；网络失败不触发换环境。

提交审核只使用 production 包：微信没有说明审核时 `envVersion` 的取值，staging 包可能让审核人员看到 staging 内容。审核通过后发布同一个包，无需重新构建。两个域名需在微信后台配置为合法域名，其中账户头像上传使用的 `uploadFile` 域名也需覆盖。

remote 会话与微信主动退出标记按所选 API 地址隔离；来源不明的旧共享会话不自动导入新命名空间，首次使用新配置可能需要重新登录。设备偏好和安装实例 ID 保留，历史本地数据不因换环境而删除。H5 保留构建时单地址选择方式，发布范围不变。

自动化覆盖环境选择、环境读取失败、配置缺失及凭据隔离，并在小程序构建产物中执行三种环境的初始化检查；微信体验版、审核预览和正式版的真实运行与生产服务连通性仍需独立验收。

微信启动只初始化账户和绑定同一账户的数据源，不预先加载所有学习资源。静默登录与历史会话恢复不等待平台隐私授权，只在明确退出后停止（[ADR 0039](../decisions/0039-sign-in-silently-before-privacy-consent.md)）；隐私授权推迟到头像、昵称、手机号等账户修改，由账户服务的 `requirePrivacyAuthorize` 或微信原生授权取得。`privacyRequired` 只记录授权是否仍待确认，供明确登录抽屉选择按钮，不作为页面或数据门槛。明确退出后，“我的”顶部入口打开当前页登录抽屉，不跳转“我的档案”；已登录后同一入口才进入 `/pages/account/index`“我的档案”，由该页直接调用账户 store 修改昵称、绑定或更换微信手机号、退出与处理注销。抽屉始终显示且默认不勾选“我已阅读并同意《用户服务协议》和《隐私保护指引》”（用户服务协议为随版本发布的小程序内页面 `/pages/agreement/index`），并用 `getPrivacySetting` 判断微信平台是否还需要必要授权；需要时由 `CtxaButton` 的微信原生 `open-type="agreePrivacyAuthorization"` 取得同意，仅在原生授权事件后进入账户服务，平台已记录同意时则在用户本次勾选后直接登录。账户服务保留 `requirePrivacyAuthorize` 检查，已取得同意时继续获取 code 并请求服务端，避免再弹一次确认。取消或未勾选不请求 code 和服务端登录；失败保留抽屉及勾选状态，成功绑定数据源后刷新当前页。fixture 只替换账户和学习数据来源，不关闭微信宿主隐私状态检查与授权交互。协议阅读及“我的”→“关于 Contexta”抽屉通过 `openPrivacyContract` 打开微信后台配置的指引。真实后台配置、原生授权事件和真机交互仍需验收，单独勾选本地状态不代表微信已授权。

《用户服务协议》同意状态由账户 store 持有（[ADR 0041](../decisions/0041-require-acceptance-of-the-current-user-agreement.md)）：每建立或确认一个新会话（静默登录、明确登录、历史会话恢复）读取一次 `/me` 的 `userAgreement`，得到 `checking`、`required`（`first` / `updated` 与待同意版本）、`accepted` 或 `unavailable`；资料修改沿用原会话，不重复读取。读取失败记为 `unavailable`，不拦截使用，也不在本地缓存“已同意”。`acceptUserAgreement` 提交弹窗所示版本，版本过期时切换到服务端返回的新版本并保持弹窗；退出或会话失效时重置。协议正文经账户 repository 的公开接口读取并缓存在本次运行中，登录抽屉每次打开时强制刷新，以取得要随登录提交的版本。`CtxaAppShell` 把 `required` 并入既有会话门，协议页以 `agreement-gate-exempt` 豁免；`privacyRequired` 为真时弹窗的“同意”改用微信原生 `agreePrivacyAuthorization`，原生事件后先清除该标记再提交协议同意，使隐私指引与用户协议一次完成。拒绝通过 `adapters/app-exit` 调用 `wx.exitMiniProgram`，H5 不退出、弹窗保持。

没有明确退出的用户在启动时自动登录或恢复登录。历史凭证只用于发起会话确认，不能单独证明当前会话可用。`stores/account.ts` 以 `checking / confirmed / expired / not-required / unavailable` 单独记录确认结果。`checking` 只由冷启动历史会话确认、自动登录和 `unavailable` 恢复触发；已经确认的会话回到前台、页面显示与业务资源读取不会重复进入全局门槛。显式微信登录失败保留在登录抽屉内，由按钮加载和抽屉错误反馈承载。会话确认遇到网络错误、超时、5xx 或无效响应时保留历史凭证供后续重试，`CtxaAppShell` 隐藏业务内容、品牌栏和一级导航，只显示“暂时无法加载学习内容，请稍后再试”，且不叠加 Toast；只有当前仍为 `unavailable` 时，回到前台才自动重试。服务端明确返回 401 时清除失效凭证，切换到“我的”页并只自动打开一次既有微信登录抽屉；用户仍需勾选协议并主动登录。登录抽屉首次消费重登录提示时，将 `expired` 转为 `not-required`，因此用户关闭抽屉后可以浏览各页的未登录占位，不会被壳层再次切回“我的”。只有服务端正常确认会话或明确进入无需确认的未登录／隐私授权流程后，页面内容才可见。服务不可用不自动降级为 fixture。自动登录失败且尚无会话时，重试不将 `unavailable` 改为 `not-required`；30 秒登录节流期间继续保留全局不可用提示。已有历史会话在不可用期间达到本地到期时间，也不清除凭证或打开登录抽屉；后续会话确认成功或服务端明确返回 401 后再转换状态。

Learning facade 分别提供词库、学习内容、收藏、进度与统计加载；这些资源只在全局会话确认通过后请求。各页按接口和界面结构独立决定降级方式，统计或收藏失败不阻塞其他已成功资源。成功数据先在内存中保留；“我的”页额外通过 `services/learning-summary-storage.ts` 按账户保存最近一次成功的进度摘要和全部词本统计，刷新失败时分别回退。两项都没有可用结果时显示一次合并提示，只有一项没有结果时只在对应卡片显示“暂不可用”。该账户数据不属于 `ctxa.cache.*`，不会被“清理缓存”删除。全局会话确认由共享壳层呈现加载状态；确认后的资源读取在页面既有框架内静默进行，不再各自显示通用加载文案。学习页将词库、学习状态和当前 Release 词条读取编排成一张学习卡，词库页将词本列表和当前学习状态编排成一个选择界面；两页在请求失败且没有内存中最近结果时保留完整框架，并分别只提供一个页面级重新加载入口。成功的空结果与未加载在领域状态中保持区分，但两者可以共享克制的空占位视觉。词本单词只从分页的词条列表取得（单词、音标与发音、释义、优先级、题数），列表中的词条标记为 `detail: 'pending'`；语境阅读与关联词由 `loadWordDetails` 按需读取：首页读取当前这一组，展开词卡后再读左右各两个，收藏页只在展开词卡时读取。**不得**为列表或进度逐词读取整本详情，否则请求数随词本大小增长并触发服务端限流。内容读取最多 6 个并发，遇到 429 或 503 短暂等待后重试两次；单个词条失败只标记该词卡（`detail: 'failed'`），在卡内重试，不影响其他词条。同一 Release 的内容不可变，因此已读取的词条在内存中复用，词条列表仍每次重新读取以确认当前 Release 与权益；读取详情时发现 Release 已被替换，会重新读取一次列表。资源切换立即通知缓存页面清除旧事实，并拒绝原账户未完成请求的晚到结果。通用请求将宿主网络异常映射为可读提示，不直接显示 `request:fail` 原文。

词卡页与答题页共用的 `loadLearning` 会独立读取账户收藏并更新共享快照，不依赖先访问收藏页，也不为收藏图标加载其他词本内容。收藏页复用同一收藏读取；收藏事实不依赖全部词本内容读取成功。收藏读取失败保留最近成功结果，不阻断学习内容；账户切换后的晚到结果及早于已确认收藏操作的旧读取不会覆盖新状态。

账户持久化按数据源隔离：remote 继续使用 `ctxa.account.session.v1`，fixture 使用 `ctxa.account.fixture-session.v1`。remote 读取旧共享键时拒绝并清除已知 fixture 会话；切换到 mock 不读取或删除正式会话。账户页使用统一 AppShell，继承主题并避让微信状态栏和胶囊。

应用级数据源切换由可注入的 Application Coordinator 统一编排，它是启动与账户切换行为的主测试 seam。测试从平台、账户状态和 transport 输入验证整个 learning facade 原子切换；Learning/Account Repository 的测试只聚焦协议映射、幂等、冲突和持久化等窄边界，避免页面级测试重复拼装数据源规则。

当前词本与完成记录是两个独立概念：`active-wordbook` 只决定当前学习范围，各词本的完成进度分别保留。Fixture 使用 `ctxa.fixture.*` 本地 persistence 保持雅思、托福示例可重复；正式账户在 `remote` 模式下由 learning repository 读写服务端。remote 映射对所有用途都使用服务端词本名称与封面，不根据 `purposeCode` 推断考试类别或覆盖词本名称。fixture 持久化不是匿名产品能力，也不能被描述成已经完成生产账号同步。

答题页经 facade 的 `viewSessionQuestion` 移动内存中的浏览位置，领域函数从对应题目的已确认状态恢复答案反馈；浏览不调用 repository，不改版本、完成事实、奖励或恢复记录。remote adapter 按会话返回的有序题目列表生成从 1 开始的本地题号，复习子集不沿用原题组题号；页面进度与结束判断使用会话题量。已处理题的下一题按题号移动，末题仍有未完成题时回到 pending 题，暂放沿用原事件协议。暂放成功后从刚才浏览的题号继续导航，不用返回内容的默认恢复位置覆盖浏览位置；整轮暂放后仍可继续循环。题组完成后仍可回看，完成和奖励只消费已确认结果。已知题目状态为已处理时，answer / reveal 直接恢复原反馈，不重复写入；服务端拒绝重复处理时重新读取会话，以已确认结果校正本地显示。

“我的档案”的近 7 天统计属于当前正式账户的全部词本，不跟随 `active-wordbook` 切换。Remote repository 使用账户级 `/api/v1/me/statistics?window=7d`；fixture 在自己的显式开发数据源内聚合，页面只消费统一结果。

词本详情的“继续学习”经 Learning facade 的 `getResumeTarget` 读取：Remote repository 每次重新读取学习状态中的可恢复会话，由领域函数选出当前词本最近活跃、仍在进行且有题目未处理的一个，再用已发布内容解析出单词；页面只拿到单词与题目位置，不接触会话 DTO。Mock 数据源不提供该能力，因此不显示按钮。

今日汇总（`getTodaySummary`）与已完成词本数（`getCompletedWordbookCount`）经 Learning facade 按需读取、不进入共享快照：页面各自持有结果，账户切换时清空，读取失败只让对应区域不显示。词本的开始学习时间与累计做题数随词本列表映射进词本模型，账户累计学完词数随成长概览映射。

成长概览也属于当前正式账户的全部词本，“今日”用于目标圆弧与目标设置，“我的”用于练习积累与伙伴余额，“我的档案”用于成长记录。Learning facade 将账户级成长摘要作为独立资源加载，并在切换账户时清空旧快照；其失败不阻断进度或近 7 天统计。Remote repository 映射奖励 DTO，通过同一已认证 transport 读取成长摘要、幂等保存可选每日题数目标。目标保存成功后只采用服务端返回的当日状态；失败保留上次确认的目标。页面通过 `composables/useDailyGoalEditor` 管理共享每日目标抽屉的打开、保存与失败状态，保存经 facade 发布新快照，同页所有目标形态随之更新；只有事件奖励、尚未载入成长概览的页面（如完成页）在打开抽屉时补读一次成长概览。目标描述、圆环比例、草稿预览与自定义输入校验是 `domain/daily-goal.ts` 中的纯函数。Fixture 仅为显式 Mock 模式提供确定性的零奖励与本地目标交互，不构成正式学习事实。

## 账户与平台边界

勋章实现见 [ADR 0030](../decisions/0030-add-account-medal-gallery-and-award-celebrations.md) 与工单 #54：remote repository 把 API 8.0.0 的 `badgeAssets` 映射为领域 `badgeCatalog`，包含当前标识、名称、说明、勋章等级、内容版本和彩色／灰度资源引用；无固定数量或标识白名单。坏目录项单独隔离，获得记录缺少对应元数据时不计入展示数量。`growth-badges` 仅组合目录与获得事实，不推导规则；昵称入口和勋章页使用同一 learning facade，不依赖当前词本。题组中途授予也后台刷新概览，换账户后的旧请求不得回填。

`useBadgeCelebrations` 提供进程内账户队列，练习页传入明确事件奖励，按账户／标识去重、合并同事件多枚。AppShell 仅在前台且其他 Dialog／BottomSheet 完全退场后展示 CtxaBadgeAwardDialog；首次引导禁用展示。练习继续与完成返回等待提示退场，换账户／认证失效取消旧操作。注册勋章明确排除于队列之外，新注册与历史补发均不弹窗；只读取成长概览中的获得记录，不新增登录通知字段或持久化收件箱。

图片来自成长概览中的完整 HTTP(S) URL，版本包含在地址中，Client 不拼地址、不打包图片、不使用构建时素材映射。Server 使用环境隔离的本地持久化目录发布图片。提示前通过 facade 的 `refreshGrowth()` 等待既有读取后发起新读取，取得管理员新增项的展示元数据；失败可使用同账户确认缓存，无元数据的提示安全跳过，不阻断练习。图片加载失败保留文字与中性占位。显式 Mock repository 返回空勋章目录；目录与奖励测试使用锁定 fixture 及受控输入，均不代表真实服务或微信真机验收。

账户与完整学习同步边界以 [ADR 0006](../decisions/0006-adopt-platform-accounts-and-backend-sync.md) 为基础；[ADR 0016](../decisions/0016-separate-mvp-wechat-and-qq-accounts.md) 取代旧合并方向，[ADR 0017](../decisions/0017-defer-h5-launch-and-reject-cross-account-phone-binding.md) 收敛当前上线范围，[ADR 0019](../decisions/0019-require-formal-account-on-all-platforms.md) 要求所有平台登录后使用学习功能：

- 微信小程序通过平台 adapter 获取一次性微信登录 code，remote repository 将其交给服务端换取正式 Contexta 会话；客户端不保存 AppSecret，也不把微信 code 当作长期凭证；
- 微信登录同时提交本机持久化的随机安装实例 ID、真机或开发者工具、操作系统和公开应用版本，供服务端区分会话并替换同一安装的旧登录。`ctxa.installation.client-instance.v1` 不包含硬件标识、微信身份或令牌，不随退出登录和缓存清理删除；
- H5 正式入口、真实 QQ Provider 联调和移动 H5 人工验收当前暂缓；既有 QQ OAuth、回调及 Cookie 刷新实现只作为未上线的正式登录工程能力保留，刷新失败后保持未登录，不回退本地访客；
- 正式后端在创建或恢复账户时返回默认昵称与稳定头像 preset。账户资料只保留头像地址；图片加载失败时只显示随包发布的品牌占位，占位不持久化、不随机重分配，也不反向上传为服务端资料；本地缓存的旧会话带有 `avatarPresetId` 时直接忽略；
- 可修改昵称；微信小程序可通过「我的档案」的 `chooseAvatar` 宿主按钮上传自定义头像（[ADR 0032](../decisions/0032-let-learners-upload-a-wechat-avatar.md)），临时文件经 `api/file-upload.ts` 交给账户 repository 上传，成功后以返回的账户资料替换当前账户。学员不能恢复预设头像；H5 和 QQ 平台头像不进入正式能力；
- 微信小程序 `getPhoneNumber` 用于可选的手机号首次绑定或换绑。未占用号码绑定到当前微信账户；号码已属于另一活动账户时只处理 `PHONE_ALREADY_BOUND`，不得转移手机号、合并账户或迁移学习及资产数据；
- 未来 H5 手机号短信登录若命中微信先行绑定的手机号，必须恢复该既有账户；H5 手机号账户先存在时，另一微信账户绑定同号仍拒绝。该未来规则由 Server 负责，Client 不推测账户归属；
- access token 的附加、失效恢复和并发刷新只能在 API 会话 transport 与账户 repository 内发生；微信会话持久化集中在 `services/account-session-storage.ts`，QQ access token 只留内存、refresh credential 只由 HttpOnly Cookie 承载；页面与 composable 不读取或拼接令牌；
- 本地倒计时、按钮禁用和格式检查只是 UX 防重复，不替代服务端验证码限流、风险校验与授权判断。

`fixture` repository 与 remote repository 已覆盖现有微信账户、昵称、头像上传、微信手机号和完整注销语义；fixture 上传只在本机显示所选图片。保留的 QQ 路径不属于当前上线验收。两者都不提供短信、同步二维码、账户合并或本地导入。Fixture 成功不得描述成云端资料已经保存。

## 设备偏好、主题与安全缓存

- `stores/preferences.ts` 使用 `ctxa.preferences.v1` 在本机保存 `system / light / dark` 主题偏好与 `us / uk` 默认发音，缺失或非法值回退为“跟随系统 + 美式发音”；这些是设备偏好，不随账户退出删除，也尚未进入服务端同步范围；
- H5 通过 `matchMedia('(prefers-color-scheme: dark)')` 读取并监听系统主题；微信小程序通过 `getAppBaseInfo().theme` 与 `onThemeChange` 跟随宿主。`AppShell` 给移动舞台附加已解析的 Light / Dark class，H5 同步根元素 `color-scheme`，小程序同步原生导航与页面背景；
- `manifest.config.ts` 与 `theme.json` 打开平台暗色能力并提供 Light / Dark 原生色，`styles/tokens.css` 仍是组件消费语义色的唯一来源。组件不直接分支系统主题，“语境透镜”标志是少数按已解析主题切换现有资产的例外；
- 默认发音偏好暂时保留但不显示设置入口；首页正面使用美式音频，背面按该词条实际音频展示口音，不缓存播放地址；
- `services/app-cache.ts` 只统计并删除 `ctxa.cache.*` 下明确可再生成的临时条目，大小由这些值的序列化 UTF-8 字节估算。当前没有已登记临时条目时正确显示 `0 B`；`ctxa.account.nickname-fallbacks.v1` 是账户缺失昵称的稳定本地映射，不属于可清缓存；
- 禁止调用 `uni.clearStorageSync()`，也禁止把 `uni.getStorageInfoSync().currentSize` 直接显示为可清理大小。账户会话、微信主动退出意图、学习状态、设备偏好和旧词库迁移键均不属于缓存。

## 正式同步边界

下列领域已经纳入同一正式用户和同一 remote 数据源边界：

- 账户与已验证身份；
- 训练会话及可恢复的会话状态；
- 当前词本与完成进度；
- 收藏；
- 近期学习统计。

正式账户的训练提交与收藏变更使用幂等键。客户端可以缓存待提交的领域事件并处理弱网重试，但服务端负责去重、冲突判定和事务；进度与统计由服务端基于已接受的训练事实计算，客户端不能直接上传汇总数字覆盖服务端结果。当前阶段只验收微信正式账户；账户、训练、进度、收藏与统计必须共同切换，避免同一页面混用互相矛盾的 fixture 与 remote 数据。

## 伙伴数据边界

伙伴形象不随 Client 打包，由服务端按 [Server ADR 0049](https://github.com/Olsondy/contexta-server/blob/main/docs/decisions/0049-register-buddies-with-server-delivered-asset-bundles.md) 下发不可变的素材包：若干全画布 SVG 图层与一份 `rigVersion` 2 清单（[ADR 0040](../decisions/0040-present-editorial-paper-buddies-with-a-wall-peek.md)）。伙伴代码按层分布如下：

- `domain/buddy/`：纯规则。`manifest.ts` 解析并校验清单（只接受 `rigVersion` 2、恰好一个 `body` 图层与完整的 `wall-peek` 入场；`ear`／`hand`／`eye`／`eyewear`／`silhouette` 的必需字段缺失或无效时整份清单不可用，未知图层角色和可选字段被忽略）；`motion.ts` 按 `naturalCorner` 决定角落与歪头方向（朝屏幕中心），把清单的扒墙姿态、爪子与动感弧线换算成 CSS 变量，并给出四帧扒墙的节拍、连点、按图层可用的待机动作池与轻点映射、待机节奏与定时退场的时间点；`page.ts` 决定伙伴页舞台按钮（含“还差 N 积分”）、缩略图状态与网格列数；`forms.ts` 给出形态名称回退、舞台标题（基础形态只用伙伴名）、未拥有伙伴的目录形态预览、按钮上方提示、状态文案和切换可用性。
- `data/buddy/repository.ts`：远端目录、拥有关系、免费领取、积分兑换与当前选择，经同一 Session transport 请求，写操作携带幂等键；名称、价格、可用状态和素材引用都来自目录；`getForms` 与 `selectForm` 映射已拥有伙伴的形态名称、等级要求、解锁事实和素材引用。未得到答复（网络失败或 5xx）的兑换在重试时沿用同一幂等键，服务端重放而不重复扣分；兑换结果带回服务端确认的积分余额。
- `data/buddy/bundle-repository.ts`：请求目录下发的完整 HTTPS 清单地址，解包 `{ bundle, requestId }`，内存去重并写入 `ctxa.cache.buddy-manifest.*`。缓存同时区分目录的素材版本，属于可被“清理缓存”删除的可再生成数据；失败或不合格时返回 `null`，不缓存失败结果。公开素材请求不携带 Bearer Token。
- `data/buddy/fixture.ts`：Mock 模式（`VITE_MOCK_PROVIDER_ENABLED=true`）的 Timi 目录，以及 Server 离线 fixture 中的 `timi/base` 与 `dalmatian/street-cool`（带眼镜）素材包，只用于自动化测试与显式 Mock；生产和预发布不回退到 Mock。
- `data/buddy/facade.ts`：页面唯一入口。保存独立伙伴快照，切换账户清空旧数据并拒绝晚到结果；伙伴失败不清空学习资源。它提供：
  - `loadCurrentBundle()`：当前伙伴在其选定形态下的素材包，只读、不领取，完成页使用；
  - `ensureCurrentBuddy()`：没有当前伙伴时发送空领取请求，由服务端给予默认伙伴 Timi，伙伴页使用；首次引导的“继续”直接发送空领取，失败时由服务端在第一次需要伙伴时补领；
  - `redeem()`：服务端返回 `409 BUDDY_ALREADY_OWNED` 时不抛错，重新读取伙伴状态并返回空余额，页面静默刷新余额、不提示；
  - 形态选择：`loadForms` / `selectForm` 读取与保存选择，按伙伴保存 `formsByBuddy`；只在成功后同步拥有关系中的 `selectedFormId`，失败保留原选择。同一伙伴旧读取不得覆盖新选择，换账户后的结果不得回填。已读取形态列表时用该列表解析素材，否则取目录中选定形态，未拥有时取首个形态；未知或缺少素材的形态不加载；
  - 领取、兑换与切换失败的用户文案统一在此翻译，页面不判断服务端错误码。
- `services/first-run-entry.ts`：首次入口的唯一协调者，判断规则在 `domain/first-run.ts`（未看过引导 → 引导；看过引导 → 不跳转。没有当前词本时首次词本页 `?entry=first-run` 只由引导结束时衔接，之后由学习首页“选择词本”入口进入）。共享 AppShell 在正式会话确认后以“词本未知”调用，因此只会打开引导；学习首页与“我的”在词本列表载入后以实际词本状态调用。单一进行中标记保证同一时刻只打开一个页面。引导按账户只打开一次，学习者完成或离开引导页后才记为已处理，同一进程内不重复打开，中途关闭应用下次仍会出现。标记按账户写入设备存储，不属于可清缓存，跨设备同步尚无服务端契约。
- 页面：`/pages/buddies/index`（从“我的”进入，当前伙伴、积分余额与目录，领取、兑换和切换）、`/pages/onboarding/index`（卡片叠：每日目标 → 认识伙伴 → 准备开始，题数模式的每日目标可跳过，伙伴卡只有“继续”；没有当前词本时替换为首次词本页，已有词本时返回原页）与练习完成页。积分余额是附带读取，失败时显示“—”，不影响伙伴。伙伴页对已拥有且返回多个形态的伙伴提供舞台滑动预览，并以同一主按钮保存形态、设为当前伙伴；两个操作依次提交，部分成功时保留服务端确认的结果并提示重试。形态读取失败可单独重试；未拥有伙伴只显示目录预览。真实服务与微信真机验收未完成。

## 多端约束

跨端 UI 以 [ADR 0007](../decisions/0007-adopt-wechat-mini-program-first-ui-baseline.md) 为基础，并由 ADR 0017 将当前发布与人工验收进一步收敛到微信小程序。H5 在稳定的小程序基线之上保留自动构建回归，重新进入发布范围前不要求移动 H5 人工验收。

### 共享能力下限

- 使用 `view`、`text`、`button` 等 uni-app 组件，核心流程优先使用 uni-app 生命周期和跨端 API。
- 共享核心流程不得依赖浏览器专属布局或测量 API。`document`、`window`、`HTMLElement`、`getComputedStyle`、浏览器 `requestAnimationFrame` 和 `ResizeObserver` 只能位于 H5 条件编译或 H5 adapter 中。
- 必须测量宿主布局时，通过平台 adapter 隔离：微信小程序使用受控的 uni-app / 小程序 selector query，H5 使用浏览器实现；共享页面只依赖统一结果。
- 删除 H5 专属增强后，页面仍必须完整显示核心内容，保持稳定关键尺寸、可滚动区域、主要操作和错误恢复能力。
- H5 外层可展示居中的移动舞台，小程序占满设备宽度；H5 舞台、模糊、复杂裁切和浏览器键盘增强不得成为小程序核心体验的前提。

### WXSS、组件隔离与设计令牌

- 设计令牌仍集中在 `src/styles/tokens.css`，并必须在实际消费它们的微信自定义组件边界内可用；是否存在 style isolation 或继承问题以生成物检查和微信真机复现为准，不能只依据开发者工具模拟器的渲染差异下结论。
- 新增或修改共享组件时，需要检查组件 JSON / runtime options、slot 内容、主题 class、全局 UnoCSS utility 和局部 scoped WXSS 的实际作用域。
- 关键宽高、间距、定位、滚动区域和内容可见性不得只依赖未经目标微信基础库和真机验证的 `min()`、`max()`、`clamp()`、`aspect-ratio`、`inset` 或 `100dvh`。
- `backdrop-filter`、`clip-path`、`mask-image`、`:focus-visible` 等视觉或浏览器能力只作为增强；小程序端必须有不会隐藏内容、阻塞点击或破坏状态表达的降级。
- 微信全局 WXSS 不生成 `*`、`*::before`、`*::after` 等已知不支持的通配规则；H5 专属选择器通过条件编译隔离。
- 同一节点不得生成重复的 WXML 事件属性。H5 的 Enter / Space、hover 和浏览器 focus 事件应按平台隔离，同时保留小程序端的可访问名称、触控尺寸和宿主支持的语义属性。

### 既有导航、安全区与字体

- 常规安全区通过 `env(safe-area-inset-*)` 处理；微信小程序顶部品牌栏通过胶囊矩形补充计算宿主安全区。
- 收藏、学习、今日、我的在微信使用官方 `custom-tab-bar` 与 `switchTab`（选中弹跳与正文离场均结束后执行，动画事件缺失时超时兜底）；原生栏呈现四个图标、实心图标加圆点的选中态和当前词卡快捷入口。H5 的 `CtxaBottomNav` 与答题页共享 `CtxaFloatingDock`。`CtxaAppShell` 预留 88px 加安全区；`useNativeTabBar` 同步主题、选中态、快捷入口与模态显隐，隐藏缓存页不得更新可见栏。共享导航由 `config/navigation.ts` 隔离，原生侧加载从同一 JSON 生成的 JS，不能导入页面注册模块。`wordCardEntry` 只共享当前词卡的账户、词本、词条、动作文案和禁用状态，不保存学习事实。答题页切换一级页只保存临时题位并离开，恢复需重新验证会话身份；快捷按钮仍走词卡的普通练习路由。四个一级页使用全局 UnoCSS 景深工具类与共享 usePageBlurTransition 控制器，替换首次 Slide Enter；page-meta 底色同步保留，非一级页和答题局部动效不变。
- `/pages/index` 仍是学习根页面；无当前词本时以 `reLaunch` 进入 `/pages/wordbooks/index`，确认后再返回学习根页面。已有当前词本时，学习卡只被动显示词本来源，用户从“我的”页面进入词库页切换并返回。
- 仓库不包含字体文件。H5（`src/styles/fonts.css`）与微信小程序（`src/App.vue` 的 `wx.loadFontFace`）都从受控 HTTPS 地址加载 Satoshi 300/400/500/700/900、Jaldi 700 与完整仓耳渔阳体 W02 / W05 的 WOFF2，以减少包体积并保留动态中文覆盖；字体加载失败时回退系统字体。上传集由 `pnpm font:prepare:full` 从本地私有字体原档生成到 `.local/fonts/full/`。Satoshi 为 Fontshare / Indian Type Foundry 官方分发文件，ITF Free Font License 允许自托管与 App 嵌入，但不允许公开再分发。
- 字体从 `https://assets.mycontexta.com/fonts` 加载，Mock 默认头像使用同域名下的 `/avatars/v1/anonymous-avatar-01.webp`；正式账户头像仍使用服务端返回的地址。

### 当前迁移状态

本节定义后续实现基线。经微信真机核验，当前页面的整体样式与 H5 差异很小，先前在开发者工具模拟器中看到的词本封面消失和大范围布局失真未在真机复现，不能再作为已确认的生产样式缺陷。首页通过移除子控件对 `touchstart` / `touchend` 的拦截恢复了按钮触控，当前生成 WXML 也已消除重复键盘事件属性；这两项问题已解决，但真机触控回归和生成物事件扫描继续作为永久质量门槛。设计令牌作用域、高级 CSS 与字体差异只在真机可复现时进入修复范围。

## 质量门槛

提交前必须通过 ESLint、Vue TypeScript 检查、Vitest 与默认构建。涉及共享页面、组件、样式或交互时，还必须按顺序执行：

1. 微信小程序生产构建并检查生成的 WXML / WXSS；
2. 使用微信开发者工具完成编译、日志、网络和基础交互排查；模拟器视觉结果只作辅助参考；
3. 在微信真机验证主要状态、Light / Dark、安全区、滚动、触控和核心操作，并以真机结果作为视觉与交互兼容性的最终标准；
4. 最后验证 375×812 与 390×844 移动 H5 视口及 H5 渐进增强。

仅在开发者工具模拟器出现、真机不复现的视觉差异，不作为生产兼容缺陷修复。无法完成真机验证时必须明确记录为未验证或受阻，不能用小程序构建成功或模拟器截图代替真机结论。当前账户与同步实现必须覆盖 fixture/remote repository 契约测试、未登录拒绝学习数据、正式会话断网回显、401/令牌失效、重复提交、弱网恢复和微信小程序真机联调；QQ OAuth、绑定任务重放/过期/冲突、双边数据合并与手机号能力在各自启用前补充对应门槛。

## 每日三项目标（ADR 0031 / API 8.1.0）

`domain/goal-plan.ts` 定义两题答案、目标数值、当日进度、当前满足状态与首次达成。`LearningRepository.goalPlan` 由正式 remote 和显式 Mock 分别实现，HTTP DTO 仅在 `remote-goal-plan.ts` 中映射；页面不维护推荐映射。facade 串行处理读取、修改和心跳上报，采用账户代际隔离，答题奖励中的最新 goalPlan 不被较早的目标读取覆盖。训练事件的旧题数奖励继续独立存在。

首次入口以服务端 required/completed/exempt 决定是否问答；required 不受旧本机已看标记影响。入口判断集中在 `services/first-run-entry.ts` 的 `checkFirstRunEntry`，只由一级页 AppShell 触发：登录并绑定正式数据源后同时读取目标计划与词本列表，再决定打开引导或放行；登录前占位数据源的“无目标计划”不会退回本机标记。决定前、读取失败（含超时）及已打开首次页面期间，一级页保持全局加载状态，失败时提供重试，不把未知当作无需引导。草稿按 `ctxa.goal-answer-draft.v1.<accountId>` 隔离，只有保存成功才继续伙伴/词本。exempt 保留旧目标，并在今日页提供主动问答入口。今日页统一编辑三项数值与整套开关；目标加载失败显示重试，不回退到旧编辑器；练习页只读展示。

`practice-time-reporter` 在练习前台串行发送 start、约 15 秒 heartbeat 和 pause；请求等待、后台与完成时暂停。设备时间不参与服务端计时，断线后重新建立计时，不补发离线时长。旧区间队列按账户清空，不转换为新计时。

应用 transport 绑定建立时的账户；账户更换后旧请求链不能借用新凭据继续发送，facade 不接受旧返回值。心跳流绑定同一训练会话，不把旧账户时间迁给新账户。当前整套达成反馈只消费明确的新练习达成标记，按日期/首次时间防止重复，普通读取和重放不庆祝。正式路径、范围和状态码见契约文档。

Mock 保留确定性的初始组合和当日投影，用于显式测试；正式 remote 从不降级到 Mock。真实微信 Provider 与部署环境端到端、微信真机视觉及触控仍待验收。
