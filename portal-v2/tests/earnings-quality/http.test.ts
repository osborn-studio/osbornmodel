import { describe, it, expect, vi } from 'vitest';
import { createQualityHandler } from '@/lib/earnings-quality/http';
import { AccessError } from '@/lib/auth-server';
import fixtures from '@/lib/earnings-quality/vendor/quality-fixtures.json';

const request=(input:unknown=fixtures.cases[0].input)=>new Request('https://osbornmodel.com/api/finance/earnings-quality',{method:'POST',headers:{origin:'https://osbornmodel.com','content-type':'application/json'},body:JSON.stringify(input)});
function deps(){return {authorize:vi.fn(async()=>({id:'owner-test'})),consumeRate:vi.fn(async()=>true),record:vi.fn(async()=>{})};}
describe('earnings candidate authorization, evidence and no retained-run claim',()=>{
 it('returns actual canonical result and pins scope, without a fabricated saved run',async()=>{
  const ports=deps(),response=await createQualityHandler(ports)(request()),body=await response.json();
  expect(response.status).toBe(200);expect(body.output.current.cashConversion.value).toBe(1.5);
  expect(body.sourceCommit).toMatch(/^[a-f0-9]{40}$/);expect(body.inputDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(body.retention).toBe('not-saved');expect(body.runId).toBeUndefined();expect(ports.record).toHaveBeenCalledWith('owner-test');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
 });
 for(const status of [401,403] as const)it(`requires authorization (${status}) before processing`,async()=>{
  const ports=deps();ports.authorize.mockRejectedValue(new AccessError(status,'Denied'));
  expect((await createQualityHandler(ports)(request())).status).toBe(status);expect(ports.record).not.toHaveBeenCalled();
 });
 it('rejects malformed input without storing private input',async()=>{
  const ports=deps();const response=await createQualityHandler(ports)(request({secret:'must-not-echo'}));
  expect(response.status).toBe(422);expect(await response.text()).not.toContain('must-not-echo');expect(ports.record).not.toHaveBeenCalled();
 });
 it('requires same origin for browser requests',async()=>{
  const r=request();r.headers.set('origin','https://evil.example');
  expect((await createQualityHandler(deps())(r)).status).toBe(403);
 });
 it('applies shared per-user rate limit',async()=>{
  const ports=deps();ports.consumeRate.mockResolvedValue(false);expect((await createQualityHandler(ports)(request())).status).toBe(429);
 });
 it('audit failure cannot be reported as a successful audited run',async()=>{
  const ports=deps();ports.record.mockRejectedValue(new Error('private backend detail'));
  const r=await createQualityHandler(ports)(request());expect(r.status).toBe(503);expect(await r.text()).not.toContain('private backend detail');
 });
 it('bounds streaming requests even without Content-Length',async()=>{
  const r=new Request('https://osbornmodel.com/api/finance/earnings-quality',{method:'POST',body:' '.repeat(131073)});
  expect((await createQualityHandler(deps())(r)).status).toBe(413);
 });
});
