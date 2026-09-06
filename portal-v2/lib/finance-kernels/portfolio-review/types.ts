/** Minimum pure upstream types, no account/provider dependencies. */
export interface Position { ticker:string; shares:number; avg_cost:number; closed_at:string|null }
export interface Decision { id:string; decided_at:string; market:string; action:'buy'|'add'|'sell'|'trim'|'pass'|'hold'; confidence:number|null }
export interface KlineBar {time:string; close:number}
export function classifyMarket(ticker: string): string {
  const t = ticker.toUpperCase();
  if (/\.(SH|SZ|BJ)$/.test(t)) return 'A';
  if (/\.HK$/.test(t)) return 'HK';
  if (/\.(TW|TWO)$/.test(t)) return 'TW';
  if (/\.(KS|KQ)$/.test(t)) return 'KR';
  if (/\.T$/.test(t)) return 'JP';
  return 'US';
}
