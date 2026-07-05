// 记忆写入（完成时, 非致命）+ FTS 检索（RLS 自动只见本人）。
import { supabaseServer } from "@/lib/supabase/server";
import { embed as realEmbed } from "./embed";
import type { NewMemoryItem } from "./build";

export interface MemoryRow { id: string; kind: string; title: string; source_ref?: string; created_at: string }

export async function saveMemoryWith(client: any, userId: string, item: NewMemoryItem, embed: (t: string) => Promise<number[] | null>): Promise<void> {
  try {
    const vec = await embed(item.content.text).catch(() => null);
    const row: Record<string, unknown> = { user_id: userId, kind: item.kind, title: item.title, content: item.content, source_ref: item.source_ref };
    if (vec) row.embedding = vec;
    await client.from("memory_items").insert(row);
  } catch { /* 记忆写入永不影响用户结果 */ }
}

export async function searchMemoryWith(client: any, userId: string, query: string, k = 20): Promise<MemoryRow[]> {
  try {
    // 用 title 子串 ILIKE 匹配：Postgres 的 simple/默认 FTS 不切分中文（"隆基绿能" 是单 token，
    // 搜 "隆基" 匹配不到），子串匹配对中文公司名友好。转义 ILIKE 通配符避免注入。
    const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
    const { data } = await client.from("memory_items")
      .select("id,kind,title,source_ref,created_at")
      .ilike("title", like)
      .order("created_at", { ascending: false })
      .limit(k);
    return (data ?? []) as MemoryRow[];
  } catch { return []; }
}

export async function saveMemory(userId: string, item: NewMemoryItem): Promise<void> {
  return saveMemoryWith(await supabaseServer(), userId, item, realEmbed);
}
export async function searchMemory(userId: string, query: string, k = 20): Promise<MemoryRow[]> {
  return searchMemoryWith(await supabaseServer(), userId, query, k);
}

// 最近记忆（无查询, 按时间倒序）——用于 historyRail。
export async function recentMemoryWith(client: any, userId: string, k = 5): Promise<MemoryRow[]> {
  try {
    const { data } = await client.from("memory_items").select("id,kind,title,source_ref,created_at").order("created_at", { ascending: false }).limit(k);
    return (data ?? []) as MemoryRow[];
  } catch { return []; }
}
export async function recentMemory(userId: string, k = 5): Promise<MemoryRow[]> {
  return recentMemoryWith(await supabaseServer(), userId, k);
}
