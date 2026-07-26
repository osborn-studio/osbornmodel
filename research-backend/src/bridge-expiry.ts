// RM-2 Task 4 / ADR-RM-003：有界 SQLite 桥的到期机器（代码侧）。
// bridge-expiry.json 随镜像分发：预切换态全 null；Gate C0 切换时写入
// cutoverDate 与 expiryDate=T+90；至多一次 owner-gated 续期（≤45 天，renewal 块）。
// 语义：null 日期 = 未到期；today > expiryDate（UTC 日期字符串比较）= 已到期。
// 到期后 /ready 仍 200（到期不得人为制造停机），但携带 bridgeExpired:true，
// 供外部合成监控关键字断言 + 每日 scheduled proof 红灯。CI 侧由
// scripts/rm2/check-bridge-expiry.ts 在 today > expiryDate 时 FAIL 全部合并。
// 文件缺失/被篡改/非法 → 抛错：启动侧经 initOrExit fail-closed，CI 侧红灯。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface BridgeRenewal {
  date: string;
  reason: string;
  newExpiryDate: string;
}

export interface BridgeExpirySpec {
  cutoverDate: string | null;
  expiryDate: string | null;
  renewedOnce: boolean;
  renewal?: BridgeRenewal;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 真实日历日校验：正则 + UTC 解析回写必须逐字相等（挡 9999-99-99 这类伪日期，checker P1）。 */
function isRealIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_DATE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

function isIsoDateOrNull(v: unknown): v is string | null {
  return v === null || isRealIsoDate(v);
}

/** UTC 日历加天数（YYYY-MM-DD 进出）。 */
export function addDaysUtc(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** ADR-RM-003 约束常量：到期 = 切换 + 90 天；至多一次续期 ≤ 45 天。 */
export const BRIDGE_TERM_DAYS = 90;
export const MAX_RENEWAL_DAYS = 45;

/** 解析并校验 bridge-expiry.json 内容；任何非法形态抛错（fail-closed）。 */
export function parseBridgeExpiry(raw: string): BridgeExpirySpec {
  const o = JSON.parse(raw) as Record<string, unknown>;
  if (typeof o !== "object" || o === null) throw new Error("bridge-expiry.json：必须是 JSON 对象");
  if (!("cutoverDate" in o) || !("expiryDate" in o) || !("renewedOnce" in o)) {
    throw new Error("bridge-expiry.json：必须包含 cutoverDate / expiryDate / renewedOnce");
  }
  if (!isIsoDateOrNull(o.cutoverDate)) throw new Error("bridge-expiry.json：cutoverDate 必须是 YYYY-MM-DD 或 null");
  if (!isIsoDateOrNull(o.expiryDate)) throw new Error("bridge-expiry.json：expiryDate 必须是 YYYY-MM-DD 或 null");
  if (typeof o.renewedOnce !== "boolean") throw new Error("bridge-expiry.json：renewedOnce 必须是 boolean");
  if (o.expiryDate !== null && o.cutoverDate === null) {
    throw new Error("bridge-expiry.json：expiryDate 已设而 cutoverDate 为 null（非法：到期必须锚定切换日）");
  }
  let renewal: BridgeRenewal | undefined;
  if (o.renewal !== undefined) {
    const r = o.renewal as Record<string, unknown>;
    if (
      typeof r !== "object" || r === null ||
      typeof r.date !== "string" || !ISO_DATE.test(r.date) ||
      typeof r.reason !== "string" || r.reason.trim() === "" ||
      typeof r.newExpiryDate !== "string" || !ISO_DATE.test(r.newExpiryDate)
    ) {
      throw new Error("bridge-expiry.json：renewal 块必须包含 date/reason/newExpiryDate（ISO 日期 + 非空理由）");
    }
    if (o.renewedOnce !== true) {
      throw new Error("bridge-expiry.json：存在 renewal 块时 renewedOnce 必须为 true（至多一次续期，ADR-RM-003）");
    }
    if (o.expiryDate !== r.newExpiryDate) {
      throw new Error("bridge-expiry.json：expiryDate 必须等于 renewal.newExpiryDate");
    }
    renewal = { date: r.date, reason: r.reason, newExpiryDate: r.newExpiryDate };
  }
  // checker P1：期限本身机器校验（不能自选到期日 / 不能无界续期，ADR-RM-003）。
  if (o.expiryDate !== null && o.cutoverDate !== null) {
    const base = addDaysUtc(o.cutoverDate, BRIDGE_TERM_DAYS);
    if (!renewal) {
      if (o.expiryDate !== base) {
        throw new Error(
          `bridge-expiry.json：无续期时 expiryDate 必须恰为 cutoverDate+90 天（应为 ${base}，得到 ${o.expiryDate}）`,
        );
      }
    } else {
      if (o.expiryDate <= base) {
        throw new Error(`bridge-expiry.json：续期必须晚于基线到期日 ${base}（得到 ${o.expiryDate}）`);
      }
      const ceiling = addDaysUtc(base, MAX_RENEWAL_DAYS);
      if (o.expiryDate > ceiling) {
        throw new Error(
          `bridge-expiry.json：续期至多 45 天（上限 ${ceiling}，得到 ${o.expiryDate}）—— 第二次续期是强制停线，回 owner 重排 RM-3`,
        );
      }
    }
  }
  const spec: BridgeExpirySpec = {
    cutoverDate: o.cutoverDate,
    expiryDate: o.expiryDate,
    renewedOnce: o.renewedOnce,
  };
  if (renewal) spec.renewal = renewal;
  return spec;
}

/** 读取随镜像分发的 research-backend/bridge-expiry.json（与 src/ 同级）。 */
export function loadBridgeExpiry(path?: string): BridgeExpirySpec {
  const p = path ?? join(dirname(fileURLToPath(import.meta.url)), "..", "bridge-expiry.json");
  return parseBridgeExpiry(readFileSync(p, "utf8"));
}

const utcDate = (d: Date) => d.toISOString().slice(0, 10);

/** null 日期 = 未到期；到期日当天仍有效，次日起到期（today > expiryDate）。 */
export function isBridgeExpired(spec: BridgeExpirySpec, today: Date): boolean {
  if (spec.expiryDate === null) return false;
  return utcDate(today) > spec.expiryDate;
}

/** 剩余天数（UTC 日历日）；null = 未设到期。0 = 到期日当天，负数 = 已超期。 */
export function daysUntilExpiry(spec: BridgeExpirySpec, today: Date): number | null {
  if (spec.expiryDate === null) return null;
  const ms = Date.parse(`${spec.expiryDate}T00:00:00Z`) - Date.parse(`${utcDate(today)}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}
