/**
 * 极简、客户端安全的 localStorage JSON 读写助手，供 Dashboard 组件复用。
 *
 * 设计要点：
 * - SSR / 无 window 环境下静默回退到默认值（不抛错），保证服务端渲染期间可调用。
 * - 解析失败（脏数据 / 旧版本结构）同样回退默认值，不污染页面。
 * - 与默认值做浅合并，便于后续给数据结构追加字段而不丢老用户的存档。
 */

/** 读取并解析指定 key 的 JSON；无值/无 window/解析失败 → 返回默认值的浅合并副本。 */
export function loadJSON<T extends object>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<T>;
    if (parsed === null || typeof parsed !== "object") return fallback;
    // 浅合并：新增字段用默认值补齐，已存字段以存档为准。
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

/** 将值序列化写入指定 key；无 window 或写入异常（隐私模式 / 配额）时静默忽略。 */
export function saveJSON<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage 不可用（隐私模式 / 超配额）时忽略，不阻断交互。 */
  }
}

/** 删除指定 key（用于「重置」按钮）。 */
export function clearJSON(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* 忽略 */
  }
}
