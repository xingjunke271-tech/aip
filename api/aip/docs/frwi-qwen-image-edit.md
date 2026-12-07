# FRWI Qwen 单图编辑接口

来源：[供应商 OpenAPI](https://p0-api.inaiai.com/openapi.json)，核对日期 2026-11-19。按用户确认，采用支持单图的接口，停止使用 qwen_edit_three_pic，不复制同一张图片填满三图字段。

接口：POST https://p0-api.inaiai.com/api/public/qwen_image21_multi_image_edit。
请求格式：application/x-www-form-urlencoded，鉴权使用服务端 apikey 请求头。

| 字段 | 文档定义 | 当前接入 |
| --- | --- | --- |
| image_urls | 必填，1～9 个图片 URL 的 JSON 数组字符串 | 仅传一项，由所选素材解析 |
| positive_prompt | 必填，编辑指令 | 图片描述 |
| negative_prompt | 默认空字符串 | 测试弹窗负面提示词 |
| width、height | 128～1920，须为 8 的倍数；默认 1088、1920 | 沿用竖图规格，显式传 768、1024 |
| batch_size | 默认 1，最少 1 | 固定 1，与参考图数量无关 |
| task_id、bid | 业务编号 | 本地任务 UUID |
| notify_url | 可空 | 配置公开回调后传入 |
| is_encrypt | 默认 false | false |
| fee、app_id | 默认 10、空字符串 | 沿用默认值 |

该接口没有 model 参数。本地标识 qwen-image21-edit 用于选择适配器。文生图仍为 generate/text2image，显示 ponyxlv2 并使用供应商默认模型。

图生图界面复用通用上传选择组件，只选一张图片，支持本地上传和素材库选取；请求传 imageFileId，API 与 Worker 各自在信任入口检查权限、归属、ready 状态、类型和 2 MB 上限，再解析参考地址。直接接口调用也可传单项 imageUrls，与 imageFileId 互斥。素材须为供应商可读取的云端 CDN 地址；本地鉴权素材可以上传、预览和用于角色维护，但不能直接供外部模型下载，提交前提示配置公开 CDN 存储，不公开本地目录或转发管理员票据。

继续使用现有任务回执校验、状态查询、回调提示唤醒、超时、取消、脱敏请求／响应快照和生成结果转存。生成接口不自动重复提交。此次仅做类型检查和构建，未调用模型测试。
