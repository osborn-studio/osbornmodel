import { expect, it } from "vitest";
import { InputSchema, sampleInput, calculate } from "@/lib/finance-kernels/three-statement";
it("keeps the exact synthetic fixture and independently balances three statements", () => {
 const out = calculate(sampleInput); expect(out.forecast.model_status).toBe("OK");
 expect(out.forecast.periods[0].income_statement.revenue).toBeCloseTo(110);
 expect(out.bridges.every(b => b.status === "OK")).toBe(true);
});
it("blocks missing opening balances, currency, sources and unbalanced actuals", () => {
 for(const field of Object.keys(sampleInput.actual)) { const v = structuredClone(sampleInput); delete (v.actual as unknown as Record<string,unknown>)[field]; expect(InputSchema.safeParse(v).success, field).toBe(false); }
 for(const v of [{...sampleInput,currency:undefined},{...sampleInput,sources:[]},{...sampleInput,actual:{...sampleInput.actual,cash:21}}]) expect(InputSchema.safeParse(v).success).toBe(false);
});

import base from "./golden/base.v1.json";
import bear from "./golden/bear.v1.json";
import fixture from "@/lib/finance-kernels/three-statement/fixture.json";
import { auditPeriod } from "@/lib/finance-kernels/three-statement";
it.each([base, bear])("matches independent rational $input.scenario golden v1 for every statement line", vector => {
 const out = calculate(InputSchema.parse(vector.input));
 expect(out.status).toBe("succeeded");
 for (const [i, period] of vector.periods.entries()) for (const statement of ["income_statement", "balance_sheet", "cash_flow_statement"] as const)
  for (const [key, value] of Object.entries(period[statement])) expect(Math.abs((out.forecast.periods[i][statement] as unknown as Record<string,number>)[key] - value), `${period.period}.${statement}.${key}`).toBeLessThanOrEqual(vector.tolerance);
 expect(out.bridges.every(b => b.status === "OK")).toBe(true);
});
it("preserves exact synthetic sample including explicit USDm and registered source dates", () => expect(sampleInput).toEqual(fixture));
it.each([
 ["revenue_growth", -1], ["revenue_growth", 11], ["gross_margin", 1.01], ["opex_percent_revenue", -0.01], ["tax_rate", 2], ["capex_percent_revenue", -1], ["depreciation_percent_opening_ppe", 2], ["dividend_payout", 2], ["dso", -1], ["inventory_days", -1], ["dpo", -1], ["dso", 3651], ["debt_change", -26], ["debt_change", Infinity],
])("rejects invalid %s=%s", (field, value) => {
 const v = structuredClone(sampleInput); Object.assign(v.forecasts[0], {[field]:value}); expect(InputSchema.safeParse(v).success).toBe(false);
});
it("rejects duplicate/out-of-order periods, wrong suffixes, excess periods, nested unknown fields and negative opening debt", () => {
 for(const patch of [
 {forecasts:[]}, {forecasts:Array(11).fill(sampleInput.forecasts[0])}, {forecasts:[sampleInput.forecasts[0],sampleInput.forecasts[0]]},
 {forecasts:[{...sampleInput.forecasts[0],period:"2026E"}]}, {forecasts:[{...sampleInput.forecasts[0],period:"FY2026A"}]},
 {actual:{...sampleInput.actual,period:"FY2025E"}}, {actual:{...sampleInput.actual,debt:-1,retained_earnings:68}},
 {actual:{...sampleInput.actual,cash:NaN}}, {actual:{...sampleInput.actual,cash:1e10}},
 {actual:{...sampleInput.actual,plug:0}}, {forecasts:[{...sampleInput.forecasts[0],source_document_ids:["unknown"]}]},
 {currency:""}, {scenario:undefined}, {sources:[{...sampleInput.sources[0],as_of:"2025-02-30"}]},
 ]) expect(InputSchema.safeParse({...sampleInput,...patch}).success,JSON.stringify(patch)).toBe(false);
 const v=structuredClone(sampleInput);v.forecasts[0].debt_change=-20;v.forecasts[1].debt_change=-6;expect(InputSchema.safeParse(v).success).toBe(false);
});
it("bounds forecast outputs as well as inputs", () => {
 const v=structuredClone(sampleInput);v.actual.revenue=1e9;v.forecasts[0].revenue_growth=10;expect(InputSchema.safeParse(v).success).toBe(false);
});
it.each([
 ["revenue_growth",0.2,"income_statement","revenue"], ["gross_margin",0.5,"income_statement","net_income"],
 ["opex_percent_revenue",0.3,"income_statement","net_income"], ["tax_rate",0.3,"income_statement","taxes"],
 ["dso",100,"balance_sheet","accounts_receivable"], ["inventory_days",100,"balance_sheet","inventory"], ["dpo",100,"balance_sheet","accounts_payable"],
 ["capex_percent_revenue",0.2,"balance_sheet","net_ppe"], ["depreciation_percent_opening_ppe",0.2,"income_statement","depreciation"],
 ["dividend_payout",0.5,"balance_sheet","retained_earnings"], ["debt_change",10,"balance_sheet","debt"],
] as const)("%s changes correct statement and cash without a plug", (field,value,statement,line) => {
 const v=structuredClone(sampleInput), baseline=calculate(v);Object.assign(v.forecasts[0],{[field]:value});const out=calculate(v);
 expect(out.status).toBe("succeeded");
 const before=baseline.forecast.periods[0],after=out.forecast.periods[0];
 expect((after[statement] as unknown as Record<string,number>)[line]).not.toBe((before[statement] as unknown as Record<string,number>)[line]);
 if(field!=="depreciation_percent_opening_ppe") expect(after.balance_sheet.cash).not.toBe(before.balance_sheet.cash);
 expect(Object.keys(after.balance_sheet)).not.toContain("plug");
 expect(Math.abs(after.balance_sheet.total_assets-after.balance_sheet.total_liabilities_and_equity)).toBeLessThan(1e-9);
});
it("slower collections consume cash without changing earnings; borrowing funds cash without changing earnings", () => {
 const before=calculate(sampleInput).forecast.periods[0];
 for(const field of ["dso","debt_change"] as const){const v=structuredClone(sampleInput);v.forecasts[0][field]+=10;const after=calculate(v).forecast.periods[0];expect(after.income_statement).toEqual(before.income_statement);
 if(field==="dso") expect(after.balance_sheet.cash).toBeLessThan(before.balance_sheet.cash);else expect(after.balance_sheet.cash-before.balance_sheet.cash).toBeCloseTo(10);}
});
it("independent checks detect tampered line items even if kernel checks claim OK", () => {
 const p=structuredClone(calculate(sampleInput).forecast.periods[0]);p.balance_sheet.cash+=1;
 const check=auditPeriod(sampleInput.actual,p);expect(check.status).toBe("ERROR");expect(check.balanceDifference).toBeCloseTo(1);expect(check.cashDifference).toBeCloseTo(1);
 const r=structuredClone(calculate(sampleInput).forecast.periods[0]);r.balance_sheet.retained_earnings+=2;expect(auditPeriod(sampleInput.actual,r).retainedEarningsDifference).toBeCloseTo(2);
});
it("rolls every period from prior cash and retained earnings, including loss years", () => {
 for(const vector of [base,bear]){const v=InputSchema.parse(vector.input),out=calculate(v);let cash=v.actual.cash,re=v.actual.retained_earnings;
 for(const p of out.forecast.periods){const c=p.cash_flow_statement;cash+=c.operating_cash_flow+c.investing_cash_flow+c.financing_cash_flow;re+=p.income_statement.net_income-c.dividends;expect(p.balance_sheet.cash).toBeCloseTo(cash,9);expect(p.balance_sheet.retained_earnings).toBeCloseTo(re,9);}
 }
});
it("escapes source and company text in safe HTML without external assets", () => {
 const v=structuredClone(sampleInput);v.company.name='<script>alert(1)</script>';v.sources[0].url='javascript:alert("x")';const html=calculate(v).html;
 expect(html).not.toContain("<script>");expect(html).not.toContain("href=");expect(html).toContain("&lt;script&gt;");expect(html).toContain("default-src 'none'");
});
it("supports ten annual periods of stable growth without missing or duplicate periods",()=>{
 const v=structuredClone(sampleInput);v.forecasts=Array.from({length:10},(_,i)=>({...sampleInput.forecasts[0],period:`FY${2026+i}E`,debt_change:0}));
 const out=calculate(v);expect(out.forecast.periods).toHaveLength(10);expect(out.status).toBe("succeeded");expect(out.forecast.periods[9].income_statement.revenue).toBeCloseTo(100*1.1**10,9);
});
