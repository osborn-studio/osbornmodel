// 原子递增当日搜索计数并按套餐配额判定（RLS：usage 仅本人可写）。
import { supabaseServer } from "@/lib/supabase/server";
import { checkQuota } from "@/lib/access/quota";
import type { AccessUser } from "@/lib/auth-server";

export async function consumeSearch(user: AccessUser): Promise<{ ok: boolean }> {
  const client = await supabaseServer();
  const period = new Date().toISOString().slice(0, 10);
  const { data } = await client.from("usage").select("searches").eq("user_id", user.id).eq("period", period).single();
  const used = data?.searches ?? 0;
  if (!checkQuota(used, user.tier)) return { ok: false };
  await client.from("usage").upsert({ user_id: user.id, period, searches: used + 1 }, { onConflict: "user_id,period" });
  return { ok: true };
}
