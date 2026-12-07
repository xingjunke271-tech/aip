/** 按配置顺序选择通道，显式选择优先模型时衔接普通容灾链。 */
export function modelCandidates<T extends { priorityOnly?: boolean }>(models: T[], selected: T | undefined, available: (model: T) => boolean): T[] {
  if (selected && !selected.priorityOnly) return available(selected) ? [selected] : [];
  const ordinary = models.filter(model => !model.priorityOnly && available(model));
  return selected && available(selected) ? [selected, ...ordinary] : ordinary;
}
