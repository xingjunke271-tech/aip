const imageAndSpeechIntervals = [15000, 15000, 10000] as const;
const videoIntervals = [60000, 30000, 15000] as const;

// 返回第几次结果查询前的等待时间，最后一档持续使用至任务结束或超时。
export function mediaPollDelay(kind: 'image' | 'image-edit' | 'video' | 'speech', pollIndex: number): number {
  const intervals = kind === 'video' ? videoIntervals : imageAndSpeechIntervals;
  return intervals[Math.min(pollIndex, intervals.length - 1)]!;
}
