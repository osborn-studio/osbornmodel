import { describe, expect, it } from "vitest";
import { readSupabaseEnv } from "@/lib/supabase/env";

describe("readSupabaseEnv", () => {
  it("三个变量齐全 → 返回对象", () => {
    const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" };
    expect(readSupabaseEnv(env)).toEqual({ url: "https://x.supabase.co", anonKey: "a", serviceRoleKey: "s" });
  });
  it("缺 URL → 抛错且信息含 SUPABASE_URL", () => {
    expect(() => readSupabaseEnv({ SUPABASE_ANON_KEY: "a" })).toThrow(/SUPABASE_URL/);
  });
  it("serviceRole 可缺省（仅 anon 客户端场景）", () => {
    const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "a" };
    expect(readSupabaseEnv(env, { requireServiceRole: false }).serviceRoleKey).toBeUndefined();
  });
});
