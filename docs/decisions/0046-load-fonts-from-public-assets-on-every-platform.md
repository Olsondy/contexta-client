# ADR 0046：H5 与小程序统一从公共资源域名加载字体，仓库不再保存字体文件

- 状态：已接受（用户 2026-12-19 确认）；已实现
- 日期：2026-12-19
- 关联：服务端 ADR 0119（字体经公共资源域名交付）

## 背景

仓库准备公开。原来 H5 把 Satoshi、Jaldi 和仓耳渔阳体五个字重的文案子集打进构建产物，仓库里同时保存 Satoshi 官方文件、仓耳渔阳体 TTF 原档和对象存储上传集。Satoshi 的 ITF Free Font License 允许自托管和嵌入应用，但不允许通过公开仓库再分发；仓耳渔阳体原档也属于私有素材。微信小程序早已从 `https://assets.mycontexta.com/fonts/` 加载同一批字体。

## 决策

- 仓库不包含任何 TTF / OTF / WOFF / WOFF2 文件，源码护栏拒绝提交字体文件，并要求 `@font-face` 地址位于 `https://assets.mycontexta.com/fonts/`。
- H5 的 `src/styles/fonts.css` 与小程序 `wx.loadFontFace` 加载同一组托管 WOFF2：Satoshi 300/400/500/700/900、Jaldi 700、仓耳渔阳体 W02（400）与 W05（700）。H5 不再使用五字重文案子集，`pnpm font:prepare` 与生成的子集样式一并删除，新增中文文案不再需要重新生成字体。
- 字体原档只保存在本地 `.local/fonts/` 或私有素材仓库。`pnpm font:prepare:full`（对象存储上传集）与 `pnpm font:prepare:intro`（开场内联子集）从 `.local/fonts/` 或 `FONT_SOURCE_DIR` 读取原档。

## 后果

- H5 首次使用中文 400/700 时各下载约 0.8MB 的完整字体，换来动态中文全覆盖；加载失败仍回退系统字体。
- H5 页面所在域名需要加入资源域名 `/fonts/` 的 CORS 白名单（服务端 `deploy/nginx/contexta-assets.conf`），否则浏览器会拒绝跨域字体并回退系统字体。
- 对象存储文件名必须与 `src/styles/fonts.css` 和 `src/App.vue` 一致。
