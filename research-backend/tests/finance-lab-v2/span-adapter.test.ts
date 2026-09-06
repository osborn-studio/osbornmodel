import { describe, expect, it } from 'vitest';
import { buildSourceSpans, parseModelJson, resolveModelFacts, validatePacket } from '../../src/finance-lab-v2/evidence';
const packet=validatePacket({entity:'DEMO',asOf:'2026-03-31',currency:'USD',question:'Test',documents:[{id:'s1',locator:'p.1',date:'2026-02-01',text:'DEMO FY2025 revenue USD 120 million.'},{id:'s2',locator:'p.2',date:'2026-02-02',text:'Other document.'}]});
function raw(evidence:unknown[]) { return [{id:'f1',entity:'DEMO',metric:'revenue',period:'FY2025',unit:'million',currency:'USD',basis:'GAAP annual',role:'actual',value:120,evidence}]; }
describe('exact registered source selection and narrow JSON envelope adapter',()=>{
  it('resolves a registered source/span pair to retained exact text and offsets',()=>{
    const span=buildSourceSpans(packet)[0];
    const facts=resolveModelFacts(raw([{sourceId:'s1',spanId:span.spanId}]),packet);
    expect(facts[0].evidence[0]).toMatchObject({sourceId:'s1',quote:packet.documents[0].text,start:0,end:packet.documents[0].text.length,sourceHash:packet.documents[0].hash});
  });
  it('rejects unknown spans, cross-document references and model-authored offset overrides',()=>{
    const span=buildSourceSpans(packet)[0];
    for(const evidence of [{sourceId:'s1',spanId:'unknown'},{sourceId:'s2',spanId:span.spanId},{sourceId:'s1',spanId:span.spanId,start:2},{sourceId:'s1',spanId:span.spanId,quote:'replacement'}]) expect(()=>resolveModelFacts(raw([evidence]),packet)).toThrow();
  });
  it('bounds span size and preserves exact source slices',()=>{
    const long=validatePacket({entity:'DEMO',asOf:'2026-03-31',currency:'USD',question:'Test',documents:[{id:'s',locator:'p.1',date:'2026-02-01',text:'0123456789'.repeat(600)}]});
    for(const span of buildSourceSpans(long)){expect(span.quote.length).toBeLessThanOrEqual(2500);expect(long.documents[0].text.slice(span.start,span.end)).toBe(span.quote);}
  });
  it('removes only one complete outer JSON fence, never accompanying prose or JSON repair',()=>{
    expect(parseModelJson('```json\n{"value":1}\n```')).toEqual({value:{value:1},outerFenceRemoved:true});
    expect(parseModelJson('{"value":1}')).toEqual({value:{value:1},outerFenceRemoved:false});
    for(const value of ['Comment\n```json\n{"value":1}\n```','```json\n{"value":1,}\n```','```json\n{}\n```\nDo this','```json\n{}\n```\n```json\n{}\n```'])expect(()=>parseModelJson(value)).toThrow();
    expect(()=>resolveModelFacts(raw([{sourceId:'s1',locator:'p.1',quote:'DEMO ... revenue USD 120 million.'}]),packet)).toThrow();
  });
});
