"use client";
import { createBrowserClient } from "@supabase/ssr";
import { readSupabaseEnv } from "./env";

export function supabaseBrowser() {
  const { url, anonKey } = readSupabaseEnv({
    NODE_ENV: process.env.NODE_ENV,
    SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return createBrowserClient(url, anonKey);
}
