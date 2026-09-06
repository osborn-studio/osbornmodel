import {MAX_BYTES,PositionSchema,QuoteSchema,DealSchema,InputSchema,type ReviewInput} from './schema';
import {csvCell} from '../trading-comps/csv';
export {csvCell};
/** A bounded RFC4180 table replaces exactly one collection in the current document.
 * Nested deal FX uses a JSON cell; blanks represent null, never zero. */
export function csvRows(csv:string):string[][]{
 if(new TextEncoder().encode(csv).length>MAX_BYTES)throw Error('CSV exceeds 64 KiB');
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
 const push=()=>{row.push(cell);cell='';closed=false;};
 for(let i=0;i<csv.length;i++){
  const c=csv[i];
  if(quoted){if(c==='"'){if(csv[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;}
  else if(c===','||c==='\r'||c==='\n'){push();if(c!==','){if(c==='\r'&&csv[i+1]==='\n')i++;rows.push(row);row=[];if(rows.length>65)throw Error('CSV exceeds 64 records');}}
  else if(c==='"'&&!cell&&!closed)quoted=true;
  else{if(closed||c==='"')throw Error('Malformed CSV');cell+=c;}
 }
 if(quoted)throw Error('Unclosed CSV quote');if(cell||row.length||closed){push();rows.push(row);}return rows;
}
export type CSVCollection='positions'|'quotes'|'deals';
const numeric=new Set(['shares','avg_cost','realized_pnl','price','control_percent','equity_value','enterprise_value','assumed_debt','cash_acquired','revenue','ebitda','unaffected_price','offer_price']);
export function asUpload(input:ReviewInput):ReviewInput{
 const next=JSON.parse(JSON.stringify(input),(key,v)=>key==='coverage'?'user-provided':v);return InputSchema.parse(next);
}
export function parseCSV(text:string,input:ReviewInput,collection:CSVCollection):ReviewInput{
 const rows=csvRows(text),headers=rows.shift();
 const schema=collection==='positions'?PositionSchema:collection==='quotes'?QuoteSchema:DealSchema;
 const keys=Object.keys(schema.shape);
 if(!headers||headers.length!==keys.length||new Set(headers).size!==keys.length||keys.some(k=>!headers.includes(k)))throw Error('CSV requires exact template columns');
 if(rows.length>64)throw Error('CSV exceeds 64 records');
 const records=rows.map(row=>{
  if(row.length!==keys.length)throw Error('Incorrect CSV column count');
  const value=Object.fromEntries(headers.map((h,j)=>{
   const s=row[j];if(numeric.has(h)){if(s && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s))throw Error('Invalid numeric cell');return [h,s===''?null:Number(s)];}
   if(h==='fx')return [h,s?JSON.parse(s):null];
   return [h,s===''?null:s];
  }));return schema.parse(value);
 });
 const next=structuredClone(input);
 if(collection==='positions')next.portfolio.positions=records as ReviewInput['portfolio']['positions'];
 else if(collection==='quotes')next.portfolio.quotes=records as ReviewInput['portfolio']['quotes'];
 else next.transactions.deals=records as ReviewInput['transactions']['deals'];
 return asUpload(next);
}
export function inputCSV(input:ReviewInput,collection:CSVCollection){
 const rows=collection==='deals'?input.transactions.deals:input.portfolio[collection];
 const keys=Object.keys((collection==='deals'?DealSchema:collection==='positions'?PositionSchema:QuoteSchema).shape);
 return [keys.map(csvCell).join(','),...rows.map(row=>keys.map(k=>{const v=(row as Record<string,unknown>)[k];return csvCell(v&&typeof v==='object'?JSON.stringify(v):v);}).join(','))].join('\r\n');
}
/** Flatten scalar values into escaped cells so every nested locator is reviewable. */
export function outputCSV(saved:unknown){
 const rows:unknown[][]=[['path','value']];
 const walk=(v:unknown,path:string)=>{if(v&&typeof v==='object')for(const [k,x]of Object.entries(v))walk(x,`${path}/${k}`);else rows.push([path,v]);};walk(saved,'');
 return rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
}
