import "server-only";
import { recordUsageEventWith, type UsageEventInput } from "@/lib/activity";
import { supabaseServer } from "@/lib/supabase/server";

export async function recordUsageEvent(userId: string, event: UsageEventInput): Promise<void> {
  return recordUsageEventWith(await supabaseServer(), userId, event);
}
