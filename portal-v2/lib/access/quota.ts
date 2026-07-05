// 按套餐的每日搜索配额（纯函数；实际计数走 A 的 usage 表）。
export function searchLimit(tier: string): number {
  return tier === "admin" ? Infinity : tier === "pro" ? 500 : 20;
}

/** used = 今日已用次数；返回 true 表示还可再搜一次。 */
export function checkQuota(used: number, tier: string): boolean {
  return used < searchLimit(tier);
}
