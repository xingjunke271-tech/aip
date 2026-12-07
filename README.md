# AIP · AI 恋爱陪伴

正式前端位于 `webs/client`，客户端交互原型和组件库位于 `webs/prototype/client`。目录、安装命令与原型资料入口见 [项目目录与独立运行](docs/project-layout.md)。

独立 HTML 静态原型：`pnpm dev:prototype` 后访问 <http://127.0.0.1:3000/>，也可直接打开 [页面与弹窗目录](webs/prototype/index.html)。说明见 [静态原型](docs/static-prototype.md)，设计基线见 [UI 组件规范](docs/ui-component-standards.md)。

产品需求已汇总为 [PRD v1.25 语音通话二期规划稿](docs/product-prd.md)：好感度 0–100、五阶段解锁，100 后私有化；媒体统一使用永久心动券，统一星币，通过来源账本区分赠送、普通余额及可提现的卖出收入。新增独立七日签到页，每日自动聊天额度 0/50/250，签到奖励见下方入口。PLUS 可浏览和购买角色，出售和出租仅限 PLUS ×5。会员月季年价格保持 39/109/399 元与 129/359/1299 元。后端多容器工作继续暂停，恢复入口见 [暂停记录](docs/framework-status.md)。

单人开发的 Web 优先基础框架。当前完成工程结构、示例角色 API、服务健康检查、PG / Redis 连接与数据库迁移配置；尚未实现登录、真实 AI 聊天、记忆和支付。

## 客户端原型

已提供电脑端与移动端 Web 可点击原型，采用全新深石墨 / 雾紫配色。包含发现、聊天、六种礼物购买与赠送、私人封面、相册、角色市场与购买申请、统一星币钱包。赠送余额仅用于平台商品，角色出售收入形成可提现额度，提现需 PLUS ×5。聊天、交易与提现为模拟流程；语音支持消息交互示例；视频、通话未接真实服务，私密模式仅演示开关。详见 [原型使用说明](docs/client-prototype.md)。

无需启动后端，单独运行：

```powershell
pnpm dev:client-preview
```

打开 <http://127.0.0.1:5174/prototype.html>。原型状态刷新后重置；市场购买或租用的角色直接保持好感度 100。

手机端预览框：<http://127.0.0.1:5174/mobile-preview.html>，可在电脑上直接操作手机布局。组件库：<http://127.0.0.1:5174/ui.html>。

七日签到页：<http://127.0.0.1:5174/prototype.html#/check-in>。普通每日签到 6 条，PLUS 为 5 星币与 2 心动券，×5 为 25 星币与 10 券；连续第 3 天额外一份，第 7 天分别送咖啡、巧克力、音乐盒。漏签重置、七天循环、三档互不叠加；开通只发聊天额度，不再赠券。

会员与心动券配置原型：<http://127.0.0.1:5174/prototype.html#/prototype/membership-config>。配置周期价格、每日聊天与签到币券基础数，×5 数量自动五倍；媒体默认消耗 1/2/30/18（视频 5 秒 720P、通话 10 分钟）。正式后台、服务端日任务与真实支付尚未接入。

## 技术栈

| 层 | 选择 |
| --- | --- |
| Web | Vue 3、TypeScript、Vite、Vue Router |
| API | Node.js 24、TypeScript、Fastify、Zod |
| 持久化 | PostgreSQL 16、Drizzle ORM / Kit、pg |
| 缓存与短期状态 | Redis 7.4、node-redis |
| App（后续） | Capacitor 8，复用 Web 构建产物 |
| 工程 | 独立 pnpm 项目、共享接口类型、Node test runner |

## 快速开始

需要 Node.js 24、pnpm 12.5.1。完整基础设施检查还需要已启动的 Docker Engine（Linux containers）。

```powershell
pnpm install:all
Copy-Item api/aip/.env.example api/aip/.env
$clientJwtSecret = node -p "require('node:crypto').randomBytes(32).toString('base64url')"
(Get-Content api/aip/.env) -replace '^CLIENT_JWT_SECRET=$', "CLIENT_JWT_SECRET=$clientJwtSecret" | Set-Content api/aip/.env
Copy-Item webs/client/.env.example webs/client/.env
pnpm infra:up
pnpm db:migrate
pnpm dev
```

访问 <http://127.0.0.1:3002>，服务状态在 <http://127.0.0.1:3002/api/health>。

没有 Docker 时仍可运行 `pnpm dev`，查看页面和示例角色；PG / Redis 就绪状态会显示失败。这不代表完整后端已就绪。

开发环境默认值只适用于本机；部署前必须设置真实连接信息。不要把后端秘密放进 `VITE_*`，这些值会进入客户端产物。修改后端端口时同步调整 `webs/client/vite.config.ts` 的代理目标。

客户端 JWT 签名密钥 `CLIENT_JWT_SECRET` 只在首次配置时生成。部署时为所有 API 副本配置同一个值，API 重启沿用该值。启用新鉴权前，先运行 `pnpm db:migrate`。

## 常用命令

```powershell
pnpm check         # 类型检查、接口单元测试、接口耗时测试及 Web / API / 后台构建
pnpm test:api      # 仅运行 HTTP 接口单元测试
pnpm test:timing   # 仅运行接口耗时测试，输出 P50 / P95
pnpm dev           # 并行启动 Web 和 API
pnpm build         # 构建 Web / API
pnpm db:generate   # 修改表结构后生成迁移（提交生成文件）
pnpm db:migrate    # 对当前 DATABASE_URL 执行迁移
pnpm infra:down    # 停止基础设施，保留数据卷
pnpm --dir api/aip start # 启动已构建 API
```

## 目录

自动化测试仅保留接口单元测试和接口耗时测试；已移除前端业务规则、内部模块与数据库集成测试。耗时测试使用 Fastify 进程内请求，依赖检查为替身，预热后每个接口采样 30 次，P95 预算为 100 ms；该结果不包含网络、真实数据库或模型耗时，不代表线上延迟承诺。

```text
webs/client/         Web 客户端与客户端原型（@aip/client）
webs/admin/          管理后台与后台原型
api/aip/             API、PG / Redis 连接、表结构与迁移
app/                 后续原生容器配置
packages/contracts/  客户端与后端共用的 TypeScript 接口
docs/                架构决策与开发顺序
```

## API

| 路径 | 用途 |
| --- | --- |
| GET /api/health | 进程存活检查，不依赖数据库 |
| GET /api/ready | PG 查询与 Redis PING；任一失败返回 503 |
| GET /api/v1/characters | 明确标记 `source: demo` 的静态示例角色 |

角色接口当前不读取 PG。角色表迁移已准备，真实角色管理在下一阶段实现。当前没有用户私有数据接口，也没有认证能力；此基础框架不是可直接上线的完整产品。

生产 Compose、数据库迁移和首次初始化步骤见 [AIP Compose 发布](docs/production-compose.md)。`vite preview` 只预览静态构建，不包含开发代理。App 配置参见 [app/README.md](app/README.md)。

开发前阅读 [开发规范](docs/development-standards.md) 和 [架构决策](docs/architecture.md)。自动化协作入口为 [AGENTS.md](AGENTS.md)。

后端已确定采用无状态多副本 API + 独立 Worker + BullMQ 队列；这些是后续实现目标，当前 Compose 仅运行 PostgreSQL 与 Redis，尚未包含 API / Worker 容器。
