# 技术决策与实现边界

2026-11-11 结构设计入口：[后端结构与数据实体设计](backend-structure-design.md)。该文件定义后续模块、实体和事务边界，尚未生成业务表或完成运行验收；现状以 [框架暂停记录](framework-status.md) 为准。

## 选择

采用 Vue 3 + Vite + TypeScript 构建移动端优先 SPA，后端使用 Fastify。保持前后端 API 分离，Web 与后续 App 共用接口。

同仓库按独立项目管理，各项目独立安装依赖、保存锁文件；仓库根目录不设 pnpm workspace，不引入微服务、复杂任务编排和额外全局状态库。出现跨页面状态需求后再加入 Pinia。

PostgreSQL 是持久化数据来源；Drizzle 是操作 PostgreSQL 的 ORM 与迁移工具；Redis 用于缓存、短期状态与 BullMQ 唤醒通知；业务任务队列和执行领取以 PostgreSQL 为准。三者不互相替代。Redis 不作为聊天记录和长期记忆的唯一存储。

目前数据库只定义角色表，避免在账号认证、会话归属尚未确定前锁死业务模型。修改 schema 后先生成和审核迁移，再执行迁移。

## 当前链路

```text
Vue Web ──HTTP── Fastify API
                   ├── pg + Drizzle ── PostgreSQL
                   └── node-redis ──── Redis
Capacitor（后续）───┘
```

当前 Web 从后端获取示例角色；就绪接口执行真实 PG / Redis 检查。启动 API 不强制基础设施存在，方便前端开发；部署健康探针应使用 `/api/ready`。就绪只检查连接，不验证迁移是否已执行，发布流程须单独执行迁移。

共享 contracts 包含接口类型与角色选项 JSON，各项目以显式本地依赖引用；部署时须包含运行时使用的 JSON。共享类型不能替代运行时校验。后续新增写入接口时，通过 Zod 或 Fastify JSON Schema 验证输入，并检查资源归属。目录与运行边界见 [项目目录与独立运行](project-layout.md)。

## App 路线

先使用 Capacitor 复用 Web UI 和业务 API，后续按需求增加推送、麦克风和音频能力。当前只有容器配置，没有创建 Android / iOS 工程，也没有原生打包产物。App 上线前必须在真机验证键盘、流式消息、音频与后台恢复。

## 已确定的多容器目标架构（待实现）

```text
Web / App → 反向代理 → 无状态 API × N → PostgreSQL
                          ├── 缓存 Redis
                          └── BullMQ / 队列 Redis → Worker × N → 模型或外部服务
                                                        └── PostgreSQL
Scheduler（按需）───────────────────────→ 队列
```

同仓库、多入口，API 与通用 Worker 默认复用镜像，通过不同命令独立运行和扩缩容。API 接收消息、落库并实时通知；聊天生成由 Worker 按会话合并处理，完整生成后分气泡推送，摘要、记忆及媒体同样由 Worker 执行。特殊依赖和资源需求明确后拆专用 Worker 镜像。

API 不依赖进程内登录状态或本地文件；迁移单独执行。任务必须幂等，明确超时、重试、并发和退出恢复；重要任务通过事务发件箱处理 PG 与队列一致性。生产队列 Redis 与缓存 Redis 使用独立实例。

API／Worker 入口、BullMQ、镜像及 Compose 服务已有未验收代码，不能视为已完成多副本运行。实际暂停状态与恢复步骤见 [框架暂停记录](framework-status.md)，约束见 [开发规范](development-standards.md)。

## 后续开发顺序

0. 落地开发工具、统一接口约定、多入口 API / Worker 与多容器验证。
1. 确定登录方式，增加用户、会话归属校验、成年人入口和隐私控制。
2. 角色数据落库，补会话与消息表，支持历史记录和分页。
3. 服务端接入模型，增加流式返回、取消、超时、Redis 限流与用量统计。
4. 对话摘要与可编辑记忆；审核敏感记忆保存策略。
5. 内测后接订阅、语音和原生 App。

模型密钥始终在后端；开发日志不要记录真实用户的私密聊天正文。

## 官方参考

- Vue + Vite：https://vuejs.org/guide/quick-start.html
- Fastify：https://fastify.dev/docs/latest/
- Drizzle + PostgreSQL：https://orm.drizzle.team/docs/get-started-postgresql
- Redis Node 客户端：https://redis.io/docs/latest/develop/clients/nodejs/
- Capacitor：https://capacitorjs.com/docs/getting-started

## 2026-11-13 AI 接入范围

用户授权恢复 OpenAI 文本适配、通道容灾及后台真实测试，未恢复主动消息事件开发或原多容器框架的整体验收。新增独立 AI Worker 入口 `api/aip/src/entrypoints/ai-worker.ts`，API 负责鉴权、配置和任务提交，文本任务在 PostgreSQL 排队并领取，BullMQ 的 `ai-text-v1` 只唤醒独立 AI Worker。详细实现及运行方法见 [聊天专项规范第 6 节](chat-experience.md#6-openai-文本接入与通道容灾2026-11-13)。

原型与真实后台保持独立：`webs/admin/src/prototype/` 和客户端原型只操作演示数据；真实后台入口为 `webs/admin/src/App.vue`，模型配置、任务队列、设定生成和译文生成使用真实接口，不导入原型业务组件。界面按原型实现，不把原型的内存发布或统计当作后端能力。


2026-11-18：文本适配扩展为 OpenAI 与 DeepSeek 两种供应商，复用既有独立 AI Worker、任务契约和容灾入口。每通道按供应商隔离 Key，指定通道不切换；没有恢复主动消息或原多容器整体验收。详见聊天专项规范的 DeepSeek 文本适配节。

2026-11-18：AI 文字／图片已改为 PG 原子领取与共享并发租约，BullMQ 只投递类型级通知；普通与优先队列容量、基础与优先专属扩展并发均由 PG 判断，通知失败保留待补发标记。规则、故障恢复及验收边界见 [聊天专项规范](chat-experience.md#pg-排队与领取bullmq-仅通知2026-11-18)。通用探针 Worker 的旧框架不代表本次 AI 领取实现或多容器验收。

2026-11-19：真实管理后台使用 Vue Router History 模式，路由、登录回跳、分类查询参数和生产静态回退要求见 [后台路由](admin-routing.md)。开发端口仍为 3001；新增生产配置仅为示例，不代表完成部署。
