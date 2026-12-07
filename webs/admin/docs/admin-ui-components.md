# 管理后台公共列表组件

2026-11-19：真实 Vue 后台统一使用 webs/admin/src/components/admin 下的公共组件，基于 Element Plus；保留业务列、字段、权限和事件处理，不引入整页字段配置引擎。

| 组件 | 职责与约定 |
| --- | --- |
| AdminSearchBar | 搜索字段插槽；统一查询、重置，可选刷新；loading 禁用重复操作；标签宽 84px、控件宽 200px；窄屏纵向排列 |
| AdminTable | 数据及列插槽；统一表头、字号、单元格间距、加载与空文案；默认 rowKey=id |
| AdminButton | 统一 Element Plus default 尺寸、13px 字号、4px 圆角；link 操作使用 12px；保留 type、禁用、loading、icon、native-type 与点击事件 |
| AdminActions | 行内、卡片及弹窗操作组，间距 12px、允许换行；按钮原有权限与状态条件由页面保留 |
| AdminToolbar | 内容区操作栏，动作与辅助说明／右侧操作插槽分离；底部留白 20px |
| AdminPagination | 统一右对齐及顶部 24px 留白，窄屏可滚动；转发页码、页容量变更事件，不保存业务筛选状态 |

管理员、角色权限、操作审计、角色管理、模型配置、任务队列、素材库和素材选择弹窗已接入适用组件。生成设定、译文、上传等弹窗中的业务按钮也使用 AdminButton。导航菜单、头像菜单和状态统计卡属于独立交互，不套用普通业务按钮的布局。

搜索查询／重置如何清理业务筛选、何时回到第一页由页面处理；组件不请求接口。表格的业务列继续使用 el-table-column，包括权限控制、固定列、媒体缩略图和模型拖动排序；操作列通过 AdminActions 放置 AdminButton。加载和空状态由公共表格呈现，文本可由业务传入。

后续新增页面优先复用这些组件，不自行复制查询／重置按钮、表格表头／行间距或分页对齐规则。统一调整在公共组件中进行，页面 scoped CSS 只管理业务内容，例如媒体卡片和模型执行链路；不重新覆盖公共控件尺寸、间距及移动端对齐。

任务详情、订单详情和只读查看模式的抽屉或弹窗可以点击遮罩关闭。编辑、上传等有待提交内容的窗口沿用各自的关闭保护。

基本结构：

```vue
<AdminSearchBar :loading="loading" @search="search" @reset="reset">
  <el-form-item label="名称"><el-input v-model="keyword" clearable /></el-form-item>
</AdminSearchBar>
<AdminTable :data="rows" :loading="loading" empty-text="暂无记录">
  <el-table-column prop="name" label="名称" />
  <el-table-column label="操作">
    <template #default="{row}">
      <AdminActions><AdminButton type="primary" link @click="edit(row)">编辑</AdminButton></AdminActions>
    </template>
  </el-table-column>
</AdminTable>
<AdminPagination v-model:current-page="page" :page-size="pageSize" :total="total" @current-change="load" />
```

本轮仅类型检查与构建，不运行界面、端到端或模型生成测试，实际交互由用户验收。生产界面与静态 HTML 原型仍为两个独立产物，不将静态原型声明为 Vue 组件消费者。

模型配置与任务队列共用 `webs/admin/src/views/ai/model-kinds.ts` 分类枚举及顺序：对话、文生图、图生图、视频、声音合成；路由分类校验也从该枚举派生，新增分类时统一维护。

分页统一提供每页条数选择：表格为 10、20、50、100（默认 20），卡片为 12、24、48、96（默认 12）；通过 AdminPagination 的 variant 区分，pageSizes 可覆盖。切换条数回到第一页。任务列表使用服务端分页，并返回对应分类的状态汇总；素材接口支持每页最多 100 条。

卡片列表复用 admin-card-grid，按内容容器宽度适配：小于 780px 为 2 列、780px 起 3 列、1100px 起 4 列、1700px 起 6 列；素材选择弹窗同样按自身内容宽度计算。

失败状态统一使用 AdminStatusTag：失败原因通过 error 传入，悬停或聚焦标签查看；任务表格、媒体卡片、任务详情和模型执行使用相同展示方式，不另占卡片空间。

角色编辑中，角色设定和角色签名的 AI 生成入口位于各自的输入框下方。签名根据角色设定生成一句中文，可编辑后应用到草稿。角色译文作为基本资料中排序之后的独立字段，翻译职业、签名及角色设定，可选繁中／英／日／韩。每种语言单独提交模型任务，角色设定译文保留原稿的 Markdown 结构和人名。结果可按语言、字段编辑，应用后随角色草稿保存并在重新编辑时回显，发布时进入角色发布快照。原稿变更会清除对应旧译文，后端校验原稿一致性。只有职业和签名的旧译文仍可打开编辑。独立译文审核流程尚未实现。

角色设定入口文案恢复为 AI 生成；简单描述选填，留空可直接点击生成，后端同样接受空描述或省略描述，依据现有资料生成，资料不足时自行补全。生成结果可编辑，确认应用后仍需保存角色草稿。

角色上架额外要求有效音色、封面、签名、国家／地区，并具备繁中／英文／日文／韩文的职业、签名及角色设定译文。未补齐时后端返回具体缺项，草稿允许暂不齐全。编辑页统计与原稿一致且三个字段均非空的语言。音频上传入口及音频预览卡片高度调整为 88px。

已上架角色仅在草稿内容与发布快照不一致时显示发布更新；只保存相同内容不视为新草稿，修改后还原为原内容同样不显示。后端按角色业务字段比较快照，返回 hasDraft；重复发布无变化草稿会被拦截。首次上架及下架后重新上架入口保留。

用户管理与反馈处理已使用公共筛选、表格、动作和分页组件；详情在可滚动抽屉内展示，业务数据保持空列表，接口与客户端后续接入边界见 [用户服务管理](user-service-management.md)。
