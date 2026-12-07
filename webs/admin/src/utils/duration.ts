// 将毫秒耗时按整数拆分为秒，最多三位小数并避免浮点尾数。
export function formatDurationSeconds(value?: number): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—';
  const milliseconds = Math.round(value);
  if (!Number.isSafeInteger(milliseconds)) return '—';
  const seconds = Math.floor(milliseconds / 1000);
  const fraction = String(milliseconds % 1000).padStart(3, '0').replace(/0+$/, '');
  return seconds.toLocaleString('zh-CN') + (fraction ? '.' + fraction : '') + ' 秒';
}

// 后台任务耗时超过 100 秒时显示分钟，最多保留两位小数。
export function formatTaskDuration(value?: number): string {
  if (value !== undefined && value > 100_000 && Number.isSafeInteger(Math.round(value))) {
    return (value / 60_000).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' 分钟';
  }
  return formatDurationSeconds(value);
}
