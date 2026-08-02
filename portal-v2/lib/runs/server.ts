import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SupabaseRunStore } from "./supabase-store";

/**
 * The single service-role composition boundary for reproducible run records.
 * Request routes receive only the narrow RunStore port and never handle the
 * service-role client or credential-bearing Supabase client directly.
 */
export function serverRunStore(): SupabaseRunStore {
  return new SupabaseRunStore(supabaseAdmin());
}
