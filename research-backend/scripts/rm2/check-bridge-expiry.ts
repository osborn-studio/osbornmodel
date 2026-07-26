// RM-2 Task 4 / ADR-RM-003：CI 桥到期门禁（research-backend CI 必需检查的一步）。
// 规则（null-safe）：
//   - expiryDate 为 null（预切换）→ PASS；
//   - today > expiryDate → FAIL（exit 1）：因该检查被分支保护要求，超期即冻结全部合并，
//     除非文件携带合法 renewal 块把 expiryDate 推后（至多一次，≤45 天，owner-gated）；
//   - 距到期 ≤14 天 → 显著警告（GitHub ::warning::），仍 PASS；
//   - 文件缺失/被篡改/非法 → FAIL（fail-closed，与启动侧 initOrExit 同规）。
import { daysUntilExpiry, isBridgeExpired, loadBridgeExpiry } from "../../src/bridge-expiry";

try {
  const spec = loadBridgeExpiry();
  const now = new Date();
  if (spec.expiryDate === null) {
    console.log("[bridge-expiry] pre-cutover (expiryDate=null) — no deadline active. PASS");
    process.exit(0);
  }
  const days = daysUntilExpiry(spec, now);
  if (isBridgeExpired(spec, now)) {
    console.error(
      `::error::bridge-expiry: SQLite bridge EXPIRED on ${spec.expiryDate} (${-(days ?? 0)} day(s) ago). ` +
        `ADR-RM-003: merges are frozen until RM-3 migration lands or the owner-gated single renewal (≤45d) is recorded in research-backend/bridge-expiry.json.`,
    );
    process.exit(1);
  }
  if (days !== null && days <= 14) {
    console.log(
      `::warning::bridge-expiry: SQLite bridge expires in ${days} day(s) (${spec.expiryDate}). ` +
        `Plan RM-3 landing or the single owner-gated renewal now (ADR-RM-003).`,
    );
  } else {
    console.log(`[bridge-expiry] active bridge, ${days} day(s) until ${spec.expiryDate}. PASS`);
  }
  process.exit(0);
} catch (e) {
  console.error(`::error::bridge-expiry: invalid or unreadable bridge-expiry.json — ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
