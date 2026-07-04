// 纯函数：给定 entitlements 行集，判断某 tier 是否解锁 kind/id 资源。'*' = 该 kind 全解锁。
export interface EntitlementRow {
  tier: string;
  resource_kind: string;
  resource_id: string;
}

export function isEntitled(
  rows: EntitlementRow[],
  tier: string,
  kind: string,
  id: string,
): boolean {
  return rows.some(
    (r) => r.tier === tier && r.resource_kind === kind && (r.resource_id === id || r.resource_id === "*"),
  );
}
