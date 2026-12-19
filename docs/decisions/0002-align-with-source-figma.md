# ADR 0002：原 Figma 决定产品流程，代码只做视觉收敛

- 状态：已接受
- 日期：2026-07-27

> 视觉配色部分已由 [ADR 0003](0003-adopt-ivory-starlight-palette.md) 取代；产品流程与页面结构决策继续有效。
> 顶部悬浮一级导航部分已由 [ADR 0005](0005-move-primary-navigation-to-bottom.md) 取代；词卡与学习流程决策继续有效。
> 本文中的 `TPO` 与“真题”仅记录原 Figma 的历史占位文案；公开内容术语与版权边界已由 [ADR 0009](0009-adopt-non-official-exam-context-practice-labels.md) 取代。
> 2026-08-21：错误后运行时 Agent 解释已由 [ADR 0014](0014-adopt-fixed-editorial-content-client-boundary.md) 取代；原 Figma 页面顺序与词卡流程结论继续有效。
> 2026-09-17：代码原型与 Demo 定位已由 [ADR 0020](0020-retire-prototype-mode-and-adopt-production-language.md) 取代；本文仅保留仍有效的学习流程与页面结构约束。

## 背景

第一版代码原型把“高频短训练”重新解释为今日任务看板，并加入底部 Tab Bar、连续天数和周节奏图。这些内容不在原 Figma 中，导致代码原型偏离已经形成的产品流程。

Figma MCP Starter 读取额度仍被限制，但通过文件的只读可见画布确认了以下稳定结构：

- 顶部深色导航包含“收藏 / 首页 / 我的”
- 首页主体是高频/低频单词卡片堆叠
- 词卡底部包含收藏与 `TPO & 词汇真题` 操作
- 真题流程包含答题、再做一题、查看释义和更多释义
- 视觉基础是米白、炭黑和低饱和金色，而不是青色数据看板

## 决策

- 原 Figma 是产品信息架构与页面顺序的来源
- UI skill 只用于排版、对比度、触控、动效和组件质量，不得改写产品流程
- 删除底部导航与仪表盘式首页
- 恢复顶部悬浮导航、词卡堆叠和 TPO 真题入口
- Agent 解释作为错误后的按需能力，不抢占主流程

## 后续

Figma MCP 额度恢复后，应对具体画板调用 `get_design_context`，补做精确的尺寸、字体和组件映射；届时以本 ADR 为边界，不再进行第二次产品重构。
