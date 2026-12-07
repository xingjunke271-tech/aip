# 管理后台开发

在本目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`，打开 <http://127.0.0.1:3001/>。开发服务器将 `/api` 请求转发到本地 API 的 3003 端口。运行模型测试还需启动 AI Worker。

本项目通过相对路径使用共享包 `../../packages/contracts`。在本目录运行 `pnpm typecheck` 做类型检查，运行 `pnpm build` 构建。

## 开发文档

- [管理后台基础](docs/admin-foundation.md)
- [素材组件](docs/admin-media-components.md)
- [后台路由](docs/admin-routing.md)
- [公共列表组件](docs/admin-ui-components.md)
- [角色管理](docs/character-management.md)
- [用户与反馈](docs/user-service-management.md)
- [项目开发规范](../../docs/development-standards.md)
- [架构与实现边界](../../docs/architecture.md)
