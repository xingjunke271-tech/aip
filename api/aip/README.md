# 后端 API 与 AI Worker开发

在仓库根目录运行 `pnpm infra:up` 启动 PostgreSQL 和 Redis。在本项目目录运行 `pnpm install --frozen-lockfile`，首次启动或有新迁移时运行 `pnpm db:migrate`。

在本目录运行 `pnpm dev` 启动 API，访问 <http://127.0.0.1:3003/api/ready> 检查依赖就绪状态。处理 AI 任务时，另开终端在本目录运行 `pnpm dev:ai-worker`。

本项目通过相对路径使用共享包 `../../packages/contracts`。在本目录运行 `pnpm typecheck` 做类型检查，运行 `pnpm build` 构建。

## 开发文档

空库运行 `pnpm db:migrate` 会应用 [数据库基线](drizzle/0000_baseline.sql)，创建当前表、索引、分区并写入初始配置。此前已执行到 0060 的开发库会自动跳过基线。仅执行过部分旧迁移的库，如需保留数据，应先用旧版迁移补到 0060，再切换到本版本。

任务存储使用 PostgreSQL 声明式分区。`ai_tasks` 按 `queue_scope` 分为五个业务分区，另有默认分区容纳未知类型或空值。API 和 Worker 通过父表读写。后续结构变更从这份基线继续生成增量迁移。

- [后端结构设计](docs/backend-structure-design.md)
- [聊天数据设计](docs/chat-data-design.md)
- [文件存储](docs/file-storage.md)
- [FRWI 单图编辑](docs/frwi-qwen-image-edit.md)
- [项目开发规范](../../docs/development-standards.md)
- [架构与实现边界](../../docs/architecture.md)
