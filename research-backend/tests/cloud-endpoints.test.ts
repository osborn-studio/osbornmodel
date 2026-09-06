import { expect, it } from 'vitest';
import { loadConfig } from '../src/config';
const base = { NODE_ENV:'production', BACKEND_API_KEY:'test', RESEARCH_STORAGE_BACKEND:'postgres', RESEARCH_DATABASE_URL:'postgresql://runtime@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres', RESEARCH_DATABASE_CA_PATH:'/run/secrets/ca.pem', PRIMARY_PROVIDER:'anthropic', PRIMARY_API_KEY:'test', VERIFIER_PROVIDER:'openai-compat', VERIFIER_API_KEY:'test', SEARCH_PROVIDER:'tavily', SEARCH_API_KEY:'test' };
const urls = ['http://localhost:8990','http://127.0.0.1:8990','http://127.0.0.1:9','http://[::1]:9','https://desktop.trycloudflare.com','https://desktop.ngrok.app','https://unapproved-provider.example','https://api.anthropic.com.attacker.test','https://user:pass@api.anthropic.com','https://api.anthropic.com?target=local'];
it.each(urls)('production rejects a configurable desktop/tunnel provider: %s', url => {
 for (const key of ['PRIMARY_BASE_URL','VERIFIER_BASE_URL']) expect(() => loadConfig({...base,[key]:url})).toThrow(/cloud/);
});
it('production accepts the documented cloud providers', () => {
 expect(loadConfig({...base,PRIMARY_BASE_URL:'https://api.anthropic.com',VERIFIER_BASE_URL:'https://api.deepseek.com'}).primary.baseUrl).toBe('https://api.anthropic.com');
});
it.each(['postgresql://runtime@localhost:6543/postgres','postgresql://runtime@127.0.0.1:6543/postgres','postgresql://runtime@desktop.trycloudflare.com:6543/postgres'])('production refuses local database endpoint %s', url => {
 expect(() => loadConfig({...base,RESEARCH_STORAGE_BACKEND:'postgres',RESEARCH_DATABASE_URL:url,RESEARCH_DATABASE_CA_PATH:'/run/secrets/ca.pem'})).toThrow(/cloud/);
});
import { AnthropicProvider } from '../src/providers/anthropic';
import { OpenAICompatProvider } from '../src/providers/openai-compat';
import { TavilyProvider } from '../src/providers/tavily';
import { BraveSearchProvider } from '../src/providers/search/brave';
import { AnySearchProvider } from '../src/providers/search/anysearch';
it('credential-bearing cloud requests reject redirects before any second endpoint',async()=>{
 let calls=0;
 const fetch:typeof globalThis.fetch=async(_url,init)=>{calls++;expect(init?.redirect).toBe('error');throw new Error('redirect refused');};
 const actions=[
  ()=>new AnthropicProvider('private','model',undefined,fetch).generate({prompt:'test'}),
  ()=>new OpenAICompatProvider('private','model',undefined,fetch).generate({prompt:'test'}),
  ()=>new TavilyProvider('private',fetch).search('test'),
  ()=>new BraveSearchProvider('private','',fetch).search('test'),
  ()=>new AnySearchProvider('private',fetch).search('test'),
 ];
 for(const action of actions)await expect(action()).rejects.toThrow('redirect refused');
 expect(calls).toBe(5);
});
