import { afterEach, expect, it, vi } from 'vitest';
import { readSupabaseEnv } from '@/lib/supabase/env';
import { embed } from '@/lib/memory/embed';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const forbidden = ['http://localhost:54321', 'http://127.0.0.1:54321', 'https://local.trycloudflare.com', 'https://x.supabase.co.attacker.test', 'https://user:pass@x.supabase.co', 'https://x.supabase.co/path'];
it.each(forbidden)('deployed Supabase refuses non-managed origins: %s', url => {
 expect(() => readSupabaseEnv({NODE_ENV:'production', SUPABASE_URL:url, SUPABASE_ANON_KEY:'public'})).toThrow();
});
it('allows managed Supabase and refuses a privileged public key', () => {
 expect(readSupabaseEnv({NODE_ENV:'production', SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:'public'}).url).toBe('https://project.supabase.co');
 for (const key of ['sb_secret_private', 'e30.' + btoa(JSON.stringify({role:'service_role'})) + '.signature']) expect(() => readSupabaseEnv({SUPABASE_URL:'https://project.supabase.co', SUPABASE_ANON_KEY:key})).toThrow();
});
it.each(forbidden)('optional deployed embedding never sends data or a key to %s', async url => {
 vi.stubEnv('NODE_ENV','production'); vi.stubEnv('EMBEDDING_BASE_URL',url); vi.stubEnv('EMBEDDING_API_KEY','private-test'); vi.stubEnv('EMBEDDING_MODEL','test');
 const fetch=vi.fn(); vi.stubGlobal('fetch',fetch);
 expect(await embed('private document')).toBeNull(); expect(fetch).not.toHaveBeenCalled();
});
