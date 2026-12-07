# 客户端开发

在本目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`，打开 <http://127.0.0.1:3002/>。开发服务器将 `/api` 请求和聊天 WebSocket 转发到本地 API 的 3003 端口。开发聊天回复、语音或生图功能时，同时启动 AI Worker。

页面按业务放在 `src/views`，共用组件放在 `src/components`，请求和 WebSocket 接入放在 `src/api`，多语言文案放在 `src/locales`。

本项目通过相对路径使用共享包 `../../packages/contracts`。在本目录运行 `pnpm typecheck` 做类型检查，运行 `pnpm build` 构建。

## 开发文档

- [项目开发规范](../../docs/development-standards.md)
- [架构与实现边界](../../docs/architecture.md)
