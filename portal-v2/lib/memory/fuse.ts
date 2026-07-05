// Reciprocal Rank Fusion：融合 FTS 与向量两路排名，去重 top-k。
export function fuseRankings<T extends { id: string }>(fts: T[], vec: T[], k = 6, kConst = 60): T[] {
  const score = new Map<string, number>(); const byId = new Map<string, T>();
  const add = (list: T[]) => list.forEach((item, i) => { byId.set(item.id, item); score.set(item.id, (score.get(item.id) ?? 0) + 1 / (kConst + i + 1)); });
  add(fts); add(vec);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => byId.get(id)!);
}
