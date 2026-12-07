# 项目目录与独立运行

各项目独立管理依赖、锁文件和 TypeScript 配置。根目录不设置 pnpm workspace；根 `package.json` 只提供便捷命令，不汇总业务依赖。

```text
api/
  aip/                 Fastify API、Worker、数据库实体与迁移
webs/
  admin/               真实管理后台，原型位于独立静态项目
  client/              正式 Web 客户端，包名 @aip/client
  prototype/           无框架依赖的静态 HTML 页面、弹窗和组件样例
    client/            Vue 客户端交互原型和组件库展示页，包名 @aip/client-preview
packages/
  contracts/           共享接口类型与角色选项
app/                   Capacitor 配置
docs/                  PRD、专项规范、原型说明和截图
```

`api` 下每个直接子目录视为独立项目；当前仅有 `aip`。API 与 Worker 保持同一项目、多入口，未拆分服务。各项目自己的 `pnpm-workspace.yaml` 仅包含当前项目，用于设置依赖构建许可，不包含其他项目。

API、后台和客户端通过 `link:../../packages/contracts` 显式引用仓库内的共享接口包，不依赖根 workspace。因此独立项目指安装、构建和运行边界独立，不代表可脱离共享目录单独复制部署。

正式客户端的 `src/views` 按发现、聊天、个人中心、签到、反馈、市场和榜单分目录。页面专用组件与页面放在一起；跨业务复用的组件放在 `src/components`。
客户端入口与根组件位于 `src` 根目录。HTTP 和 WebSocket 接入、有状态的界面逻辑、路由、语言、全局样式与通用工具分别放在 `api`、`state`、`router`、`locales`、`styles` 和 `utils`。

正式管理后台的 `src` 同样按职责组织。AI、角色、道具、商品与订单、用户、反馈及素材库页面放在各自的 `views` 子目录。共享组件和组合式逻辑放在 `components` 与 `composables`，请求、路由、会话、样式和工具分别放在 `api`、`router`、`state`、`styles` 和 `utils`。

## 后端源码目录

```text
api/aip/src/
  app.ts                 Fastify 应用组装与健康检查
  entrypoints/           API、Worker、迁移和管理初始化入口
  infrastructure/       运行配置、数据库和缓存连接、队列连接、进程退出
  db/                    Drizzle 表定义
  jobs/                  通用 Worker 的探针任务契约与处理器
  locales/               客户端错误文案
  modules/
    ai/
      ai.routes.ts       后台模型配置与任务 API
      channels/          通道密钥、余额查询与调度
      providers/         供应商适配与响应处理
      tasks/             共用的容量、领取租约与唤醒通知
      text/              文本模型路由与任务执行
      media/             媒体通道配置、任务、供应商状态查询和结果入库
    chat/
      conversation/      会话、消息、轮次和聊天设置
      reply/             待回复消息、提示词、模型回复和执行指标
      outreach/          开场白和主动消息
      memory/            聊天记忆和摘要
      photos/            拍照设置和聊天图片
      voice/             语音消息
      assets/            聊天道具、礼物和素材目录
      realtime/          WebSocket、在线状态和未读数
      relationship/      好感度和私人伴侣
```

角色、管理、用户、交易、市场、榜单、反馈和文件继续位于 `modules/` 的各自业务目录。AI 模块处理供应商与共用任务机制，聊天模块负责聊天任务的业务规则。

## 安装与检查

在仓库根目录运行 `pnpm install:all`，或进入各项目运行 `pnpm install --frozen-lockfile`。各项目均可独立执行 `pnpm typecheck`；API、后台及客户端可执行 `pnpm build`。

根目录 `pnpm check` 依次执行类型检查、接口单元测试、接口耗时测试和构建。根目录可能由 pnpm 自动生成用于管理 pnpm 版本的锁文件，该文件不管理子项目依赖。

## 开发入口

- 客户端：根目录执行 `pnpm dev:client`，正式入口 <http://127.0.0.1:3002/>。正式构建输出到 `webs/client/dist`，生产站点的 `/ui.html` 返回 404。
- 客户端可点击原型与组件库：根目录执行 `pnpm dev:client-preview`，分别访问 [原型](http://127.0.0.1:5174/prototype.html) 和 [组件库](http://127.0.0.1:5174/ui.html)。预览构建使用 `pnpm --dir webs/prototype/client build`，输出到 `webs/prototype/client/dist`。预览项目复用正式客户端的组件和全局样式。

- 管理后台：根目录执行 `pnpm dev:admin`，地址 http://127.0.0.1:3001/。
- 静态原型：根目录执行 `pnpm dev:prototype`，地址 http://127.0.0.1:3000/；也可直接打开 `webs/prototype/index.html`。
- API：`pnpm --dir api/aip dev`。
- 同时启动 API 与客户端：根目录执行 `pnpm dev`。
- 迁移：根目录执行 `pnpm db:generate`、`pnpm db:migrate`；仍须单独执行，不随副本启动迁移。

正式 Web 客户端使用 History 路由，部署时将 `/login`、`/register`、`/account` 和 `/chat` 等页面路径回退到 `index.html`。`/api/` 继续转发到 API，静态资源按实际文件路径读取。

Docker Compose 保持根目录作为构建上下文，Dockerfile 位于 `api/aip/Dockerfile`，以便带上共享接口包。目录整理不代表多容器和 Worker 框架已完成验收，状态仍以 [框架暂停记录](framework-status.md) 为准。

## 原型资料

后台静态原型位于 `webs/prototype`，客户端交互原型位于 `webs/prototype/client`。说明及截图放在 `docs`。原型说明及已有截图位置如下：

- [客户端原型说明](client-prototype.md)
- [管理后台原型说明](admin-prototype.md)
- [原型截图目录](prototype-previews/)
- [独立 HTML 静态原型](static-prototype.md)
- [UI 组件规范](ui-component-standards.md)

秘密配置和本地上传资料随 API 项目保留在本地，禁止提交到源码或复制进 Docker 镜像。

2026-11-18：后台 Vue 原型目录与 prototype.html 已移除；管理后台仅保留真实应用入口。后台静态原型统一位于 webs/prototype，预览为 http://127.0.0.1:3000/admin-overview.html。

本地端口：静态原型 3000、管理后台 3001、客户端 3002、API 3003；前后端 Vite 代理指向本地 API 3003。AI Worker 健康端口仍按本地环境配置。
