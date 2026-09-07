import { createHash } from 'node:crypto';
import { AccessError } from '@/lib/auth-server';
import { analyzeEarnings, validateInput } from './vendor/earnings-quality.mjs';
import manifest from './vendor/manifest.json';

export interface QualityPorts {
  authorize(): Promise<{id:string}>;
  consumeRate(userId:string): Promise<boolean>;
  record(userId:string): Promise<void>;
}
const headers = {'cache-control':'private, no-store','x-content-type-options':'nosniff'};
class HttpError extends Error { constructor(readonly status:number, readonly code:string, message:string){super(message);} }
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
async function readInput(request:Request):Promise<unknown>{
  const reader=request.body?.getReader();
  if(!reader)throw new HttpError(400,'BODY_REQUIRED','请提供财报事实。');
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>131072){await reader.cancel();throw new HttpError(413,'INPUT_TOO_LARGE','输入超过128 KiB。');}chunks.push(part.value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new HttpError(400,'INVALID_JSON','请输入有效JSON。');}
}
export function createQualityHandler(deps:QualityPorts){
  return async(request:Request):Promise<Response>=>{
    try{
      const user=await deps.authorize();
      const origin=request.headers.get('origin');
      if(origin&&origin!==new URL(request.url).origin)throw new HttpError(403,'ORIGIN_DENIED','请求来源不允许。');
      if(!await deps.consumeRate(user.id))throw new HttpError(429,'RATE_LIMITED','请求过于频繁，请稍后重试。');
      const raw=await readInput(request);
      let input;
      try{input=validateInput(raw);}catch{throw new HttpError(422,'INVALID_FACTS','请检查事实、来源日期、完整年度期间和数值口径；缺失数据不能补造。');}
      const output=analyzeEarnings(input);
      // Audit only the authenticated use, never facts, source URLs or Thesis text.
      await deps.record(user.id);
      return Response.json({input,output,inputDigest:hash(input),outputDigest:hash(output),releaseDigest:manifest.sha256,sourceCommit:manifest.sourceCommit,retention:'not-saved'}, {headers});
    }catch(e){
      const known=e instanceof HttpError||e instanceof AccessError;
      return Response.json({error:{code:e instanceof HttpError?e.code:e instanceof AccessError?'ACCESS_DENIED':'SERVICE_UNAVAILABLE',message:known?e.message:'评测或审计服务暂不可用；未声明保存成功。'}},{status:known?e.status:503,headers});
    }
  };
}
export interface QualityReceipt {
 input:ReturnType<typeof validateInput>;output:ReturnType<typeof analyzeEarnings>;
 inputDigest:string;outputDigest:string;releaseDigest:string;sourceCommit:string;retention:'not-saved';
}
