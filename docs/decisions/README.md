# 决策记录

已接受的 ADR 按编号存放在本目录。下表按主题列出开始相关工作前要读的决策；新增 ADR 或改变主题归属时同步更新本表，不写状态、版本或日期。

- 悬浮一级导航、答题操作栏原位切换、续做快捷入口或今日页 Bento 内容 → [悬浮导航与今日布局 ADR 0034](0034-adopt-floating-navigation-and-today-bento-layout.md)。
- 每日目标、首次引导问答或今日页目标编辑 → [三项目标 ADR 0031](0031-set-three-part-daily-goals-through-two-question-onboarding.md)。
- 练习时长、前台计时、心跳或旧区间队列迁移 → [ADR 0031](0031-set-three-part-daily-goals-through-two-question-onboarding.md)、[服务端计时接入 ADR 0033](0033-report-practice-presence-for-server-owned-timekeeping.md)。
- 首次引导卡片叠、伙伴介绍与交接到首次词本页 → [ADR 0025](0025-show-per-question-xp-before-answering.md)、[引导合并伙伴卡 ADR 0047](0047-merge-the-onboarding-buddy-card-into-the-hand-off.md)。
- 自定义头像上传 → [头像上传 ADR 0032](0032-let-learners-upload-a-wechat-avatar.md)。
- 伙伴视觉、素材包解析、扒墙探头入场、待机与点击动作 → [伙伴扒墙探头 ADR 0040](0040-present-editorial-paper-buddies-with-a-wall-peek.md) 与 [ADR 0024](0024-adopt-daily-practice-goals-and-companion-rewards.md)。
- 勋章目录、获得反馈或展示入口 → [勋章展示 ADR](0030-add-account-medal-gallery-and-award-celebrations.md)、[勋章参考图与通用提示词](https://github.com/Olsondy/contexta-server/blob/main/resources/badges/silver/README.md)。
- 新增页面或异步区域的加载体验改造 → 必须遵守 [异步页面与资源加载标准](../design/UI_DESIGN.md#异步页面与资源加载标准) 与 [加载设计交付流程](../design/ENGINEERING_RULES.md#加载设计交付流程)。
- UI、组件、主题、字体、动效或可访问性 → [全局设计系统](../../DESIGN.md)、[UI 设计规范](../design/UI_DESIGN.md)、[UI 工程规则](../design/ENGINEERING_RULES.md)。
- 工作触及既有产品或架构决策 → [决策记录](./)；共享 UI、跨端样式或运行时验收还必须阅读 [微信小程序优先基线 ADR](0007-adopt-wechat-mini-program-first-ui-baseline.md)。
- 内容来源标签、固定解析、Agent/TTS 触发或生成类埋点 → [固定编辑内容 Client 边界 ADR](0014-adopt-fixed-editorial-content-client-boundary.md)、[非官方语境练习 ADR](0009-adopt-non-official-exam-context-practice-labels.md) 与 [通用来源标签 ADR 0038](0038-use-generic-source-labels-for-card-reading-and-practice.md)（取代前两者中写死考试名的标签规则）。
- 首页词组扇形、词卡原位展开、左右换组／换词手势、中间按钮与进度抽屉 → [词组浏览与原位展开 ADR 0042](0042-browse-words-as-a-fanned-group-and-open-a-word-in-place.md)。
- 词卡阅读点赞或长按复制 → [阅读点赞 ADR 0037](0037-like-the-card-reading-from-a-floating-pill.md)。
- 《用户服务协议》正文、同意弹窗或协议版本 → [协议同意 ADR 0041](0041-require-acceptance-of-the-current-user-agreement.md)。
- 付费词本锁定与试学、兑换码、虚拟支付购买或获客来源上报 → [付费词本与单题挑战 ADR 0043](0043-gate-paid-wordbooks-and-share-single-question-challenges.md)。
- 答题页头部（单词、音标、滚动收起）、答题操作栏格位、返回图标、发给朋友与挑战页 → [答题页头部与发给朋友 ADR 0044](0044-expand-the-practice-header-and-share-any-question-with-friends.md)。
- 词本用途与主题的展示位置、首页标题小字 → [用途与主题展示 ADR 0045](0045-show-wordbook-purpose-and-theme-only-where-the-wordbook-is-introduced.md)。
- 学习者在答题页报告题目问题 → [题目问题反馈 ADR 0035](0035-report-a-question-problem-from-a-bottom-sheet.md)。
- 字体文件、H5 / 小程序字体加载地址或字体维护脚本 → [统一托管字体 ADR 0046](0046-load-fonts-from-public-assets-on-every-platform.md)。
