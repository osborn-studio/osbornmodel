import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SupabaseRunStore } from "./supabase-store";
import { SupabaseRunHistoryStore } from "./history-store";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * The single service-role composition boundary for reproducible run records.
 * Request routes receive only the narrow RunStore port and never handle the
 * service-role client or credential-bearing Supabase client directly.
 */
export function serverRunStore(): SupabaseRunStore {
  return new SupabaseRunStore(supabaseAdmin());
}

/** Owner reads stay on the cookie-bound authenticated client so RLS is a second boundary. */
export async function serverOwnerRunHistory(): Promise<SupabaseRunHistoryStore> {
  return new SupabaseRunHistoryStore(await supabaseServer());
}

/** Admin cross-owner reads exist only behind purpose-audited database RPCs. */
export function serverAdminRunHistory(): SupabaseRunHistoryStore {
  return new SupabaseRunHistoryStore(supabaseAdmin());
}

const RUN_RATE_LIMITS = {
  submit: { limit: 30, windowSeconds: 60 },
  list: { limit: 120, windowSeconds: 60 },
  detail: { limit: 120, windowSeconds: 60 },
  replay: { limit: 10, windowSeconds: 60 },
} as const;

export type RunRateAction = keyof typeof RUN_RATE_LIMITS;

/** Fail closed if the atomic server-side counter cannot be consumed. */
export async function consumeRunRateLimit(userId: string, action: RunRateAction): Promise<boolean> {
  const bound = RUN_RATE_LIMITS[action];
  const { data, error } = await supabaseAdmin().rpc("consume_run_api_rate_limit", {
    p_user_id: userId,
    p_action: action,
    p_limit: bound.limit,
    p_window_seconds: bound.windowSeconds,
  });
  if (error || typeof data !== "boolean") throw new Error("run rate limit unavailable");
  return data;
}
