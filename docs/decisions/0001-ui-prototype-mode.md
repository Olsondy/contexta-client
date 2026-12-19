# ADR 0001：先采用 uni-app UI 原型模式

- 状态：已被 ADR 0020 取代
- 日期：2026-07-27

> 本文只保留早期建库背景。UI 原型模式已由 [ADR 0020](0020-retire-prototype-mode-and-adopt-production-language.md) 整体取代；“真题库”等历史范围用语的公开内容术语与版权边界已由 [ADR 0009](0009-adopt-non-official-exam-context-practice-labels.md) 取代。

## 背景

原计划直接在 Figma 中创建第一版原型，但当前 Figma MCP Starter 读取额度已耗尽，无法稳定完成 canvas-first 工作。产品的核心学习闭环仍需要尽快被看见、点击和验证。

## 决策

先在独立的 uni-app 子项目中开发 mock-data UI 原型：

- 以代码中的设计令牌和可复用组件作为当前设计源
- 只实现高频短训练的主要路径与必要异常状态
- 暂不连接生产服务、真实 TTS、真题库或 Agent
- 优先保证 H5 与微信小程序的移动端体验

## Figma 备忘

Figma 额度恢复或原型稳定后，运行 H5，并使用不占 Starter 读额度的 `generate_figma_design` 将界面捕获回现有 Figma 文件。

回捕不是简单截图归档：应先确认组件命名、设计令牌、关键状态和两个目标移动视口，再将捕获结果整理成可继续编辑的 Figma 页面。

产品流程的对齐规则由 [ADR 0002](0002-align-with-source-figma.md) 补充：原 Figma 决定信息架构，代码原型不再自行重构流程。

## 影响

好处是开发与交互验证不会被 Figma 配额阻塞，后续页面也能直接复用原型组件。代价是回捕时需要一次设计整理，并且当前代码中的工作品牌、文案与视觉令牌仍可能迭代。
