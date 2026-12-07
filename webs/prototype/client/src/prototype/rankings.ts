// 按统计值降序排列榜单，同分并列排名并使用稳定编号排序。
export function rankEntries<T extends { id: string; score: number }>(
  entries: T[],
) {
  const sorted = [...entries].sort(
    (a, b) => b.score - a.score || a.id.localeCompare(b.id),
  );
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || entry.score !== sorted[index - 1]!.score)
      rank = index + 1;
    return { ...entry, rank };
  });
}
export const rankingPeriods = [
  { id: "day", label: "日榜" },
  { id: "week", label: "周榜" },
  { id: "month", label: "月榜" },
  { id: "all", label: "总榜" },
] as const;
export type RankingPeriod = (typeof rankingPeriods)[number]["id"];

// 根据统一榜单日历计算起始日期，周榜从周一开始。
export function rankingPeriodStart(
  today: string,
  period: RankingPeriod,
): string {
  if (period === "all") return "0000-01-01";
  if (period === "day") return today;
  if (period === "month") return `${today.slice(0, 7)}-01`;
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
