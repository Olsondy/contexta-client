# ADR 0012：迁移 Contexta 客户端基础标识

- 状态：已接受
- 日期：2026-08-14

## 背景

用户可见品牌与 UI 工程命名空间已经迁移到 `Contexta` 和 `ctxa`，但客户端仓库、package、本地存储键以及字体和默认头像的远程目录仍保留 Toelix 标识。这会让新工程继续依赖废弃品牌，并使部署配置、调试数据和资源路径难以与当前产品对应。

产品尚未上线，也没有需要保留本地数据的既有用户，因此本次不需要旧键读取、双写、数据搬迁或回滚别名。服务端标识与接口不属于本次客户端迁移范围。

## 决策

- Git 仓库和 package 名统一为 `contexta-client`，远程地址使用 `git@github.com:Olsondy/contexta-client.git`；当前工作区中的本地目录不因本决策自动改名。
- 客户端本地存储键统一使用 `ctxa.*` 前缀，包括账户会话与资料回退、设备偏好、fixture 学习状态、安装标识、幂等键、词库偏好和可再生成缓存。历史访客头像与匿名学习键已退出运行时使用，现行边界见 ADR 0019。
- 不读取、迁移或删除旧 `toelix.*` 键；开发环境中如仍存在旧数据，由开发者自行清理宿主存储。
- 微信小程序运行时字体和公共默认头像使用受控对象存储中的 `contexta-assets/fonts` 与 `contexta-assets/avatars`（现行地址为 `https://assets.mycontexta.com/fonts` 与 `https://assets.mycontexta.com/avatars`）。
- UI 代码继续使用 `ctxa` / `Ctxa`；不把仓库或资源迁移扩展为任何服务端更名。

## 后果

- 新安装只会产生 `ctxa.*` 本地数据，缓存清理也只识别 `ctxa.cache.*`。
- 尚未上线的开发数据不会从旧键自动恢复，避免为不存在的生产用户长期维护兼容分支。
- 资源存储需要在 `contexta-assets/fonts` 与 `contexta-assets/avatars` 下保持现有文件名和跨域访问策略；客户端构建成功不能替代资源可访问性或微信真机加载验证。
- ADR 0010 与 ADR 0011 中暂时保留旧基础标识的边界被本决策取代，其余品牌和 UI 命名空间决策继续有效。

## 2026-11-05 资源地址调整

上述旧对象存储地址已由 `assets.mycontexta.com` 取代：小程序字体使用 `/fonts/`，Mock 默认头像使用 `/avatars/v1/anonymous-avatar-01.webp`。正式账户头像继续使用服务端返回的地址。
