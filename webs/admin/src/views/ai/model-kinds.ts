// 模型配置、任务列表和路由共用的分类枚举，数组顺序即页签顺序。
export const modelCategories = [
  { id: 'chat', modelLabel: '对话模型', heading: '对话模型', taskLabel: '对话任务' },
  { id: 'image', modelLabel: '文生图模型', heading: '文生图模型', taskLabel: '文生图任务' },
  { id: 'image-edit', modelLabel: '图生图模型', heading: '图生图模型', taskLabel: '图生图任务' },
  { id: 'video', modelLabel: '视频模型', heading: '视频生成模型', taskLabel: '视频任务' },
  { id: 'speech', modelLabel: '声音合成模型', heading: '声音合成模型', taskLabel: '声音合成' },
] as const;

export type ModelKind = typeof modelCategories[number]['id'];
