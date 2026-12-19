# Server Client API 契约锁定说明

> 文件名为兼容既有文档入口而保留；旧占位契约已经退役，不再是实现依据。

## 当前协议事实

Client 当前锁定 API 12.10.0（Server commit `03f99b0f9839db70362c51cfa57e58e699859545`）。12.10.0（Server ADR 0115）以兼容方式在 `GET /store/products` 的商品中增加可选的 `regularPriceFen` 与 `priceSwitchAt`：只在有尚未到时的定时切换时成对返回，无切换时省略（不为 `null`）；单本商品的 `productId` 是价位道具 ID，没有绑定价位的付费词本不返回单本商品。Client 已接入（[#184](https://github.com/Olsondy/contexta-client/issues/184)）：remote repository 成对映射两个字段（缺一按无切换），购买页方案卡按剩余时间显示首发价何时恢复或单本何时调价，单本商品缺失时按权益判断已解锁或会员有效；下单原样回传目录中的 `productId`。12.9.0（Server ADR 0103 §2 的 2026-12-13 修订）以兼容方式在单题挑战作答结果中增加 `questionAccuracy`：同一环境、同一题目所有挑战的答对次数占作答次数的整数百分比，含本次作答，不足 20 次时为 `null`，同一 `Idempotency-Key` 重放原值；Client 已接入（[#166](https://github.com/Olsondy/contexta-client/issues/166)）：remote repository 映射该字段（缺失时按 `null`），挑战页把它作为作答提示的第二行（Client ADR 0044 §5 修订）。12.8.1 以兼容方式在积分兑换伙伴（`POST /api/v1/me/buddies/redemptions`）、兑换码（`POST /api/v1/me/entitlements/redemptions`）与订单查询（`GET /api/v1/store/orders/{orderId}`）响应中增加 `badgesGranted`，分别承载首次兑换付费伙伴的“结伴同行”与开通年度会员的“岁岁相伴”；两个兑换在同键重放时返回空数组，订单每次读取都重复本单授予。Client 已接入（[#165](https://github.com/Olsondy/contexta-client/issues/165)）：repository 映射为领域字段，缺少该字段视为无授予，页面交给共享勋章队列按账户去重后提示（ADR 0030）。默认目录同步为 12 枚（8 银 4 金），Client 按目录渲染，无本地白名单。12.7.0 以兼容方式在词本元数据（公开目录、词本详情、个人词本）中增加 `themeName`，读取当前主题名，Client 据此在词本选择页与词本详情展示用途与主题（ADR 0045）。12.6.0 以兼容方式在 `available` 挑战中增加 `word` 与 `pronunciation`（与词本成员摘要同形，音频 ID 可空），挑战页头部据此显示单词和音标；朋友播放这些音频不需要词本权益。12.5.0（Server ADR 0103 §2 / Client ADR 0044 §4–5）以兼容方式新增单题挑战：`POST /training-sessions/{sessionId}/questions/{questionId}/share-challenge`（需要 `Idempotency-Key`；新令牌 201、本账户已有令牌 200，同一账户同一道题始终同一令牌）返回 `token` 与可空的 `shareImageUrl`（1000×800 卡片图，签名地址 1 小时有效）；`GET /share-challenges/{token}` 返回不含答案的 `available`（带 `sharedByMe`）或只含 `wordbookId` 的 `unavailable`；`POST /share-challenges/{token}/answers`（需要 `Idempotency-Key`）返回对错、`wordbookId` 与含解析的完整题目，错误 `SHARE_CHALLENGE_NOT_FOUND` / `OWN_SHARE_CHALLENGE` / `SHARE_CHALLENGE_UNAVAILABLE`（`details.wordbookId`）；微信登录的 `acquisition` 增加可选 `shareToken`。Client 已接入（[#131](https://github.com/Olsondy/contexta-client/issues/131)）：learning repository 映射三个端点和三个错误码，挑战链接为 `/pages/challenge/index?token=<令牌>`，登录时把启动参数里的 `token` 作为 `shareToken` 上报（只接受 URL 安全字符，其余省略）；真机与真实服务联调待验收。12.4.0（Server ADR 0104 §4 微信虚拟支付 / Client ADR 0043 §3）以兼容方式新增购买：`GET /store/products?wordbookId` 返回词本买断与季度、年度会员（`priceFen`、`durationDays`、`purchasable`、`reason: owned | membership_active | pending_order | unavailable`）；`POST /store/orders`（需要 `Idempotency-Key`，请求体带 `productId`、可选 `wordbookId` 与当次 `wx.login` 的 `loginCode`）返回原样交给 `wx.requestVirtualPayment` 的 `mode`、`signData`、`paySig`、`signature`；`GET /store/orders/{orderId}` 返回 `created | paid | granted | failed | closed` 与开通的权益，服务端会节流地实时查单。错误 `PRODUCT_UNAVAILABLE` / `ENTITLEMENT_ALREADY_OWNED` / `MEMBERSHIP_ACTIVE` / `PENDING_ORDER` / `PAYMENT_SIGNING_FAILED` / `ORDER_NOT_FOUND`。Client 已接入（[#132](https://github.com/Olsondy/contexta-client/issues/132)）：购买页只在订单为 `granted` 时提示开通成功，确认超时保留为确认中并可重新查询；真实沙箱与真机支付待验收。12.3.0（Server ADR 0104 访问控制、权益与兑换 / Client ADR 0043 §2–3）以兼容方式新增付费词本：词本元数据带 `accessTier` 与 `trialWordCount`，`/me/wordbooks` 带 `access: { learnable, expiresAt }`，成员摘要带 `access`；没有权益时付费词本非试学词的 `GET /release-items/{id}` 与 `POST /training-sessions` 返回 `403 WORDBOOK_ACCESS_REQUIRED`；新增 `GET /me/entitlements`（每条带 `durationDays`）与 `POST /me/entitlements/redemptions`（需要 `Idempotency-Key`，错误 `REDEMPTION_CODE_INVALID` / `REDEMPTION_CODE_EXPIRED` / `ENTITLEMENT_ALREADY_OWNED` / `RATE_LIMITED`）。Client 已接入（[#130](https://github.com/Olsondy/contexta-client/issues/130)）：试学之后的成员只读摘要、不请求全文，记为锁定词（读全文时遇到 403 也归为锁定）；首页只发试学词并以单独一组的解锁卡收尾；兑换页按 `durationDays` 显示季度 / 年度会员，并把连续的会员合成一行。12.2.0（Server ADR 0103 / Client ADR 0043 §1）以兼容方式在微信登录请求体增加可选 `acquisition: { scene?, channel? }`；Client 已接入（[#129](https://github.com/Olsondy/contexta-client/issues/129)）：`purpose: login` 时读取 `uni.getLaunchOptionsSync()` 的 `scene` 与启动参数 `ch`（渠道小程序码路径约定为 `<page>?ch=<渠道标识>`，小写字母、数字、连字符，最长 32 位，Client 先转小写），不合规的值直接省略，静默与明确登录都携带；服务端只在本次登录创建新账户时记录，账户关闭认证不携带。12.1.0（Server ADR 0102 / Client ADR 0041）以兼容方式新增《用户服务协议》：公开的 `GET /api/v1/legal/user-agreement` 按章节返回当前版本，`/me` 增加 `userAgreement`（`currentVersion`、`acceptedVersion`、`acceptanceRequired`），`PUT /api/v1/me/user-agreement-acceptance` 只接受当前版本、过期返回 `409 USER_AGREEMENT_VERSION_OUTDATED`，微信登录可选携带 `acceptedUserAgreementVersion`；Client 已接入（[#95](https://github.com/Olsondy/contexta-client/issues/95)）：账户 repository 映射协议、同意状态与同意接口，`409 USER_AGREEMENT_VERSION_OUTDATED` 映射为 `UserAgreementOutdatedError`（携带 `details.currentVersion`），明确登录时附带登录抽屉读取到的版本；静默登录不附带。此前 12.0.0 系列 commit `b659d6c` 以兼容方式在词本 `cover` 中增加无字小图 `thumbnailUrl`，`cover.url` 改为印有中英文书名的封面（Server ADR 0101）；Client 在小封面位置使用 `thumbnailUrl`，旧缓存缺少该字段时回退到 `cover.url`。API 10.0.0 引入的内容能力：`cardReading.title` 必含英文 `en` 与中文 `zh`，来自冻结内容；词卡先展示英文标题和全部英文段落，再展示中文译文。旧缓存没有标题时不展示标题，待重新读取后更新。真实服务已确认返回双语标题，微信真机展示待验收。

API 11.3.0 只新增 `releaseItemContent.relatedVocabulary`（Server ADR 0096 / Client ADR 0036）：必填数组，每项为 `{ term, relation, noteZh }`，`relation` 为 `synonym | antonym | derivative | collocation | confusable`，随 Release 冻结，不带词义归属；旧版本内容返回空数组。remote adapter 映射为领域对象，页面不依赖 DTO；`learningPriority` 形状不变，只是来源改为按词本用途与主题冻结的评估。2026-11-18 连接本地服务完成微信真机验收；staging／production 尚未部署。

API 12.0.0（Server ADR 0100 / Client ADR 0040）是不兼容版本，只替换伙伴素材包响应：清单升为 `rigVersion: 2`，图层新增 `silhouette`（`variant`、`part`、`side`）、耳朵 `hinge`／`range`、手 `range`、眼睛可选 `look` 与必带 `slide` 的 `eyewear`；入场改为 `wall-peek`（`tilt`、`cut`、八个 `{x,y,r}` 姿态及 `grip`、`wave`、`arcs`）。免费伙伴改为 Timi，Sunny（`robot`）改为 30 积分兑换。`domain/buddy/manifest.ts` 只接受 `rigVersion: 2`，旧版本或任何必需字段无效都会隐藏伙伴；Mock 素材包换为 Server 离线 fixture 的 `timi/base` 与 `dalmatian/street-cool`。扒墙探头、剪影主题切换和动作池由 ADR 0040 后续 ticket 接入，当前入场仍用旧采样弹簧（从 `hidden` 到 `rest` 位移）并暂不显示剪影。真实服务联调与微信真机验收待完成。

API 11.4.0 只新增词卡阅读点赞（Server ADR 0097 / Client ADR 0037）：`GET`、`PUT`、`DELETE /api/v1/release-items/{releaseItemId}/card-reading/like`，均需 Bearer，写操作需 `Idempotency-Key`，响应 `{ like: { count, likedByMe } }`。计数跟随阅读文字，由服务端决定；点赞数不在词条内容里。remote adapter 把 `RELEASE_ITEM_NOT_FOUND`、`RELEASE_REVOKED`、`RELEASE_CHANGED` 映射为“不可点赞”并隐藏入口，其他失败可重试；Mock 数据源按单词给出 0、7、1286 三档样例。真实服务联调与微信真机验收待完成。

API 11.2.0 只新增 `POST /api/v1/training-sessions/{sessionId}/questions/{questionId}/reports`（`reportQuestionProblem`，Server ADR 0094 / Client ADR 0035）：请求必带 `Idempotency-Key`，正文只含 `category` 与可选 `note`；新报告返回 201，同一题已有待处理报告返回 200，Client 都按成功处理；`REPORT_LIMIT_REACHED`（429）映射为当日上限提示，其余错误按可重试失败处理。remote repository 已接入并有正式 fixture 测试，fixture 模式只模拟成功；真实服务联调与微信真机验收待完成。

API 11.1.0 为公开词本目录、词本详情与个人词本列表统一新增必填 `description: string | null`。描述读取词本当前元数据，不随 Release Item 冻结，修改后无需重新发布；公开目录与详情的 ETag 随描述变化更新。remote 映射将 `null` 转为空字符串，其余保留正式文案，词库选择页展示非空描述并省略空描述区域；不从名称拼接，也不回退到 fixture。显式 Mock 模式继续保留排版示例。接入与真机验收状态见 [词本描述排版](../design/UI_DESIGN.md#词本描述排版api-1110)。

2026-11-06 已使用本机配置的真实 API 地址完成只读联调：公开目录经 Client remote repository 返回正式描述，词本详情返回相同文案（均为 200），详情使用 `If-None-Match` 返回 304。个人词本列表已通过正式跨边界 fixture 验证非空／空描述及元数据刷新；用户随后确认正式服务微信真机验收通过。自动化只读联调未创建账户或学习事实。

勋章已按 [ADR 0030](../decisions/0030-add-account-medal-gallery-and-award-celebrations.md) 对齐 [Server ADR 0067](https://github.com/Olsondy/contexta-server/blob/main/docs/decisions/0067-grant-account-medals-and-report-new-awards.md) 的可配置目录并锁定 API 8.0.0。`GET /api/v1/me/rewards.badgeAssets` 是完整目录，每项包含稳定字符串 `badgeId`、当前 `name`／`description`、`material: silver | gold`、16 位内容版本、完整 `colorUrl`／`grayscaleUrl`、尺寸和 PNG 格式。Client 映射为领域目录，无七枚白名单或本地名称／条件表；按服务端顺序关联 `badges` 的获得事实，动作和阈值不对 Client 公开。图片由 Server 本地持久化目录交付，版本化 URL 可缓存，不使用 S3 或构建时素材配置。注册勋章新旧账户均静默，获得时间采用原始 `createdAt`，不增加登录通知字段。运行时代码及契约测试已接入，真实服务与微信真机验收尚未完成。

Client 已将 Server 生成物锁定在 `contracts/server/`：

- OpenAPI：`contracts/server/openapi.v1.json`
- 跨边界 fixture：`contracts/server/fixtures.v1.json`
- 来源与校验值：`contracts/server/source.json`
- 生成 TypeScript：`src/api/generated/server-api.ts`

当前锁定来源与校验值见 `contracts/server/source.json`，内容 schema 为 `client-content.v2`。9.0.0（Server ADR 0076）是不兼容版本：账户 `avatar` 变为 `preset`（`presetId`）与 `custom`（`avatarId`）两种类型，均带完整 `url`；新增仅接受微信小程序会话的 `POST /api/v1/me/avatar`（multipart 字段 `file`，必须带 `Idempotency-Key`，24 小时成功上传上限由管理员配置，默认 10 次，Server 开放前返回 `AVATAR_UPLOAD_NOT_AVAILABLE`），Client 账户 repository 已接入。8.1.0 增加两题目标配置、三项目标投影及前台时段累计，四个正式端点已通过 remote adapter 接入；新增字段不改变旧题数奖励语义。8.0.0 将勋章标识开放为目录内稳定字符串并交付展示元数据；同步包含 6.0.0 的时区扩展：`timezone` 为 IANA 字符串，业务日期、目标与统计直接采用返回值，时间戳按设备本地时间显示，不推导授予。5.2.0 是兼容版本（Server ADR 0058）：新增 `GET /api/v1/me/today`，返回服务端自然日当天的答题数、发放的 XP 与积分，以及按词本拆分的当天记录；`GET /api/v1/me/wordbooks` 的每个词本增加 `learning.firstLearnedAt` 与 `learning.totalHandledQuestionCount`，顶层增加 `completedWordbookCount`；`GET /api/v1/me/rewards` 增加按账户去重的 `learnedWordCount`。Client 已全部接入：“今日”页的积分、XP、题数卡与“今天练过的词本”，词本详情的开始学习与累计做题，练习积累的完整学完与已完成词本；这些数字只取服务端返回值，Client 不相加、不估算。5.1.0 是兼容版本：伙伴形态新增必填展示名 `name`，素材包图层新增 `eyewear` 角色及其 `slide` 位移，付费伙伴洋葱 `onion` 由草莓 `strawberry` 替换，并新增 120 积分的熊猫 `panda`、布偶猫 `ragdoll-cat`，以及 70 积分、带 `scholar`／`gardener`／`explorer` 三个进阶形态的小牛 `calf`（Server ADR 0049 修订、ADR 0052）。Client 已展示接口返回的形态名称；解析素材包时仍跳过 `eyewear` 图层，眼镜动画尚未接入。5.0.0（Server ADR 0051 学习用途）是不兼容版本：词本的 `directionCode`／`directionName` 替换为必填的 `purposeCode`／`purposeName`，不保留旧字段；请求、路径以及 4.1.0 引入的逐题 `xpPreview`、账户 `level`、事件 `sessionLevelUp` 与七日答题／目标统计不变。本次音频可选适配的四个无音频／部分音频夹具已包含在该服务端提交中。来源 hash 以 `contracts/server/source.json` 为准。词本目录的 `purposeName` 展示服务端确认的学习用途，`purposeCode` 只作识别（[ADR 0026](../decisions/0026-show-wordbook-learning-purposes-separately-from-content-contexts.md)）；内容 `learningPriority` 可为 `null`，Client 暂不展示该等级。既有微信登录与手机号冲突语义不变。

使用以下命令同步或检查契约：

```bash
pnpm contract:sync
pnpm contract:check
```

`contract:sync` 默认从相邻 `contexta-server/docs/api` 读取，也可通过 `CONTEXTA_SERVER_CONTRACT_DIR` 指向只包含正式生成物的目录。同步时必须同时通过来源 hash 校验；Client 不导入 Server 源码或运行时包。

## 伙伴形态接入

已拥有伙伴通过 `GET /api/v1/me/buddies/{buddyId}/forms` 读取 `name`、`accountLevel`、`requiredLevel`、`unlocked`、`available` 与可空素材引用；不根据账户等级在客户端推导解锁。`PUT /api/v1/me/buddies/{buddyId}/form` 提交 `{ formId }` 并携带 `Idempotency-Key`，只采用返回的 `selectedFormId` 与完整形态列表；它不改变当前伙伴、不消费积分。`BUDDY_FORM_LOCKED` 与 `BUDDY_FORM_NOT_AVAILABLE` 映射为可理解的状态提示，失败不改选择。未拥有伙伴继续使用目录预览。真实服务联调与微信真机验收尚未完成。

## 练习心跳契约（11.0.0）

Client 锁定 Server commit `cbad911a7959a02007cf45fab32960e5e654198d`。`POST /api/v1/me/practice-heartbeats` 按前台生命周期串行发送 start、heartbeat、pause，序号和时钟标识来自服务端；约 15 秒心跳，不上传设备日期或补报离线时间。断线后重新 start，目标进度只使用服务端确认；旧账户区间队列清空，不再重放。旧接口已退役，新旧版本必须协调部署。实现与验收边界见 [ADR 0033](../decisions/0033-report-practice-presence-for-server-owned-timekeeping.md)。用户已在真机确认心跳成功及累计时长增长；后台、断线和时钟偏差等边界尚待独立验证。

## Client 边界

> [Client ADR 0033](../decisions/0033-report-practice-presence-for-server-owned-timekeeping.md) 对应 [Server ADR 0083](https://github.com/Olsondy/contexta-server/blob/main/docs/decisions/0083-measure-practice-time-from-server-received-heartbeats.md)。API 11.0.0 已接入，旧区间规则仅保留作历史记录。

可选音频的领域映射和播放边界见 [ADR 0027](../decisions/0027-treat-release-audio-as-optional-learning-content.md) 与 [ADR 0029](../decisions/0029-play-frozen-audio-and-simplify-single-accent-display.md)。客户端按冻结音频 ID 调用 `GET /api/v1/audio-assets/{audioAssetId}/playback`，使用短期地址播放且不持久化；缺音频不影响文本学习。真实服务和微信真机播放验收待完成。

- `src/api/generated/server-api.ts` 是协议 DTO 的只读生成结果，只允许由同步脚本更新。
- `src/repositories/account.ts` 与 `src/data/learning/remote-*.ts` 负责 DTO 到 Client 领域模型的映射。
- 页面、组件、store 和纯领域代码不得导入生成 DTO，也不得直接调用 `uni.request`。
- 当前发布与人工验收只覆盖微信小程序。H5 与小程序都必须登录正式账户后使用学习功能；既有 QQ OAuth 契约可以保留，但不代表 H5 正式入口已经上线。Client 不保留本地访客数据源。
- 微信登录请求的可选 `client` 对象包含随机安装实例 ID、`device | devtools` 运行环境、平台和公开应用版本。当前 Client 总是提交该对象；字段保持可选只用于兼容已经发布的旧 Client。Server 用它区分管理端会话，并在同一安装重新登录时撤销旧会话。
- 可编辑资料为昵称与微信小程序头像（ADR 0032）。Client 只保留头像 `url` 用于展示，不保存 `presetId`／`avatarId`；上传错误码在 repository 内映射为次数用完（`RATE_LIMITED`）、图片无法处理（`AVATAR_IMAGE_INVALID`）、服务暂不可用（`AVATAR_STORAGE_UNAVAILABLE`、`AVATAR_UPLOAD_NOT_AVAILABLE`、5xx）与其他失败；同一图片网络失败后重试复用原幂等键。H5 头像上传、H5 短信登录、跨渠道绑定/合并均无当前契约，不能恢复旧占位实现。
- 微信手机号绑定或换绑使用 `phoneCode`，需要近期认证时由 Client 重新取得 `wx.login` code；完整号码、code 和 token 不进入 URL、日志或错误详情。收到 `PHONE_ALREADY_BOUND` 时只显示通用拒绝，不转移手机号、不合并账户，也不迁移学习或资产数据。
- 未来 H5 短信登录命中微信先行绑定的手机号时必须由 Server 恢复该既有账户；H5 手机号账户先存在时，另一微信账户绑定同号仍拒绝。Client 不自行实现该账户解析。
- 训练答题只提交选择值。复习会话只含部分题目时，客户端按返回列表顺序归一化本地题号，保持 questionId、已确认状态与答案不变；当前题量来自会话，不使用词条完整题组数量。正确性、进度、需复习、完成与统计由 Server 判定；skip 保持 pending，不产生需复习，也不能完成单词。
- 词卡读取现有 `getMyWordLearningState`，repository 将 `completed`、`needsReviewCount`、`nextPurpose` 与 `inProgressSession` 的状态、已答数和总题数映射为领域状态；入口依次区分续做学习／复习、复习错题、已完成后再练一次、首次开始。“复习错题”后附服务端确认的待复习题数，“再练一次”后附当前词完整题组的总题数。创建或恢复题组仍采用最新读取的 `nextPurpose`；无需扩展服务端接口或由 Client 推算待复习题。
- 账户级成长概览使用 `GET /api/v1/me/rewards`，返回累计 XP、积分余额、服务端自然日当日有效题数与目标、练习日和徽章。每日目标使用带 `Idempotency-Key` 的 `PUT /api/v1/me/daily-goal`；`null` 关闭目标，非空值为 1–100 的整数。Client 仅展示服务端返回的当日重算状态，不按本地答题事件推算 XP、余额或题数。
- `appendTrainingEvent` 包含必填 `reward`。remote repository 把被接受的 answer / reveal 映射为 `TrainingEventReward`（本题 XP、本 Session 已发放 XP `sessionXpGranted`、首次完成积分 `completionPointsGranted`、本事件授予的徽章 `badgesGranted`、累计 XP、积分余额、当日目标状态、`goalReachedByEvent`，`idempotent` 映射为 `replayed`），与更新后的 Session 一起经 facade 的 `answerSession` / `revealSessionAnswer` 返回，并同步 facade 缓存的成长概览；skip 不映射奖励。`SESSION_VERSION_CONFLICT` 或 `QUESTION_ALREADY_ANSWERED` 时重新读取 Session，answer / reveal 保留请求题目的浏览位置并恢复已确认反馈；不自动重发事件，奖励为 `null`，已有成长缓存时重新读取 `GET /api/v1/me/rewards`，不合成事件奖励。完成事件（Session 变为 completed）或非重放事件明确授予勋章后，facade 在后台重新读取 `GET /api/v1/me/rewards` 以取得连续练习与徽章，不阻塞该题反馈；练习页完成汇总只使用完成事件的奖励和这次读取结果。练习页只在 `goalReachedByEvent` 为真且非重放时播放一次达标提示；旧宠物与装扮接口已移除。
- 4.1.0 新字段（Server ADR 0050）的映射均在 `data/learning/remote-dto.ts` / `remote-repository.ts`，缺失或畸形时安全降级为 `null`（表示“未知”），页面不得据此估算：
  - Training Session 每道题的 `xpPreview: { base, correctBonus, claimedToday }` 映射为题目状态的 `xpPreview`；今天已计题两者为 0。它只是预告，不保证随后结算。
  - `GET /api/v1/me/rewards` 与事件 `reward` 的 `level: { level, levelStartXp, nextLevelXp }` 映射为 `AccountLevel`，`nextLevelXp` 为 `null` 表示已是最高配置等级；事件的 `sessionLevelUp: { from, to } | null` 映射为本 Session 的跨级。facade 用事件等级更新缓存的成长概览，事件未带等级时保留上次已知值。
  - `GET /api/v1/me/statistics?window=7d` 每天的 `handledQuestionCount` 与 `goalReached`（当天没有目标为 `null`）以及 `totalHandledQuestionCount`、`goalReachedDayCount` 映射到七日汇总；本机缓存中没有这些字段的旧结果视为未知。
  - fixture repository 与没有奖励参数的 Server 一致：等级为 Lv 1、门槛 0、`nextLevelXp: null`，每题预告为 0。
  - 伙伴形态接口 `GET/PUT /api/v1/me/buddies/{buddyId}/forms|form` 已随本版本锁定，由 #13 接入。
- 伙伴目录、拥有关系、免费领取、积分兑换及当前选择经 `data/buddy/repository.ts` 映射。目录形态给出 `bundleVersion` 与完整 `assetBundleUrl`，清单解包 `{ bundle, requestId }`，只使用服务端返回的完整图层 URL，不拼接域名或路径。公开素材请求不携带 Bearer Token；缓存以 URL 和目录版本共同区分。
- Release 410 / `RELEASE_REVOKED` 必须清除当前可渲染题目并回到不可练习状态，缓存不能绕过吊销。

## 已退役占位假设

旧文档曾描述短信 challenge/exchange、头像上传、QQ/微信合并、本地访客导入、客户端提交 `correct`、共享题目语境和“跳过即需复习”。这些内容与正式 P0 契约冲突，已经删除，不能作为兼容目标。

## 验收边界

契约锁定、类型检查、fixture 测试和跨端构建只能证明 Client 对已冻结协议的实现一致。当前发布仍需使用真实微信 Provider、发布部署环境和微信真机完成端到端验收；真实 QQ Provider 与移动 H5 验收已暂缓，不再阻塞当前小程序发布。

## ADR 0031 三项目标历史契约（8.1.0）

以下旧区间上报及补传描述仅为历史记录，已由上方 11.0.0 心跳契约取代。

来源为 Server #78 的已提交生成物，commit 与 SHA-256 由 `contracts/server/source.json` 锁定，`pnpm contract:check` 校验生成类型与源文件一致。`remote-goal-plan.ts` 是唯一新增 DTO 映射边界：

| 操作 | 正式接口 | 载荷 / 语义 |
| --- | --- | --- |
| 读取 | `GET /api/v1/me/goal-plan` | 读取模式、required/exempt/completed、三项进度、业务日期/时区、当前满足状态和首次达成事实；七日 history 保留在锁定契约中，当前页面只消费当天投影 |
| 问答 | `POST /api/v1/me/goal-plan/answers` | schedule、intensity、intent=initial；仅传答案，不传客户端套组或推荐值；不自动发起 replace |
| 编辑 | `PUT /api/v1/me/goal-plan` | targets 与 enabled；整数范围为 minutes 1–1440、questions 1–100、words 1–1000 |
| 时段 | `POST /api/v1/me/practice-intervals` | sessionId 与 UTC ISO startedAt/endedAt；每段最多 300 秒，起点距接收不超过 24 小时 |

写操作带 8–160 字符 Idempotency-Key。问答与编辑在未确认失败后复用同一请求的 key；一次成功后新的操作采用新 key。时段以会话和毫秒起止构造稳定 key，规范 UTC 后发送，存入 `ctxa.practice-intervals.v1.<accountId>`，读目标时重试该账户有效期内的待传时段。成功后删除，超出 24 小时移除；400/404/409/410/422 的确定拒绝不盲重试。存储失败时仅当前内存重试可用，系统强退前尚未截断的时段不保证保存。这不是离线练习模式。

区间不能超出所属会话创建至完成，已完成会话允许末段补传，superseded/revoked 不接受。客户端在答题/查看答案请求前暂停时段，不把请求等待或最终完成后的回看解释上报；普通未完成会话的前台解释继续累计。切后台及完成弹窗暂停，延迟 tick 切为不超过 300 秒的片段。未来时间由服务端拒绝，页面提示检查设备时间，不伪造或平移原时段。跨日拆分、多设备并集和首次达成由服务端负责。

mode=legacy 的旧账户不自动升级，保留原题数设置，可主动回答两题；required 的账户继续必答引导。三项读失败不会展示旧目标编辑器。`satisfied` 与 `achievement` 分开，关闭/提高目标不擦除首次达成；仅非重放的 `achievedByRequest` 或事件 `goalPlanAchievedByEvent` 驱动三项庆祝。调整、重开、历史补传和普通读取静默，原 daily.goalReached 与题数勋章语义不变。

验证包括锁定的 Server fixtures 经正式 transport/repository/facade、幂等失败恢复、账户隔离、输入边界和页面计时测试；尚未执行部署环境下真实微信账户端到端或微信真机验收。Server 工单关闭不是生产部署证据。

悬浮快捷入口按 ADR 0034 与当前词卡按钮共用普通练习路由，不新增 API。既有 createOrResumeTrainingSession 决定开始或恢复；内部 resumeOnly / resumeSessionId 仅供显式恢复读取既有会话，校验账户与内容身份，不改变快捷按钮语义。
