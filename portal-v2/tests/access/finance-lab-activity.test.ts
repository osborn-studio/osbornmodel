import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks=vi.hoisted(()=>({user:vi.fn(),entitled:vi.fn(),record:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({requireUser:mocks.user,assertEntitled:mocks.entitled,accessErrorResponse:(error:{status?:number})=>[401,403].includes(error.status??0)?Response.json({error:'denied'},{status:error.status}):null}));
vi.mock('@/lib/activity-server',()=>({recordUsageEvent:mocks.record}));
import { POST } from '@/app/api/activity/route';
import { normalizeFinanceLabPageView, normalizePageView } from '@/lib/activity';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
beforeEach(()=>{vi.resetAllMocks();mocks.user.mockResolvedValue({id:'member'});mocks.entitled.mockResolvedValue({id:'member'});});
const post=(body:unknown)=>POST(new NextRequest('https://portal.test/api/activity',{method:'POST',body:JSON.stringify(body)}));
it.each(LAB_SKILLS)('$id records only an authenticated exact skill page view, not inputs or full URLs',async skill=>{
 const event={event_kind:'page_view',route:'/finance/lab',http_method:'GET',resource_type:'skill',resource_id:skill.id};
 expect(normalizeFinanceLabPageView('/finance/lab',skill.id)).toEqual(event);
 expect((await post({route:'/finance/lab',skillId:skill.id})).status).toBe(204);
 expect(mocks.entitled).toHaveBeenCalledWith('skill',skill.id);expect(mocks.record).toHaveBeenCalledWith('member',event);
});
it.each([
 {route:'/finance/lab?skill=equity.dcf-workbook',skillId:'equity.dcf-workbook'},
 {route:'/finance/lab?runId=private',skillId:'equity.dcf-workbook'},
 {route:'/history',skillId:'equity.dcf-workbook'},
 {route:'/finance/lab/',skillId:'equity.dcf-workbook'},
 {route:'/finance/lab',skillId:'equity.generic-dcf'},
 {route:'/finance/lab',skillId:'equity.dcf-workbook?private'},
 {route:'/finance/lab',skillId:['equity.dcf-workbook']},
 {route:'/finance/lab',skillId:null},
 {route:'/finance/lab',skillId:'equity.dcf-workbook',runId:'private'},
 {route:'/finance/lab',skillId:'equity.dcf-workbook',input:{revenue:100}},
 {route:'/finance/lab',skillId:'equity.dcf-workbook',resource_id:'other'},
])('rejects invalid route/ID/extra fields without an event: %j',async body=>{expect((await post(body)).status).toBe(400);expect(mocks.record).not.toHaveBeenCalled();expect(mocks.entitled).not.toHaveBeenCalled();});
it.each([401,403])('does not write for denied identity or skill (%s)',async status=>{
 if(status===401)mocks.user.mockRejectedValue({status});else mocks.entitled.mockRejectedValue({status});
 expect((await post({route:'/finance/lab',skillId:'equity.dcf-workbook'})).status).toBe(status);expect(mocks.record).not.toHaveBeenCalled();
});
it('preserves the existing generic page event semantics',async()=>{
 expect((await post({route:'/finance/lab'})).status).toBe(204);expect(mocks.record).toHaveBeenCalledWith('member',normalizePageView('/finance/lab'));expect(mocks.entitled).not.toHaveBeenCalled();
});
