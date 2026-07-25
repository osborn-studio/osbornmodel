# RM-0 Contract Fixtures (2026-07-25)

All payloads below are **synthetic**, derived from `research-backend/tests/*.test.ts` and the type definitions in `src/`. No production data. Baseline commit `f4398d02`.

Auth for every route except `/health`: `Authorization: Bearer <BACKEND_API_KEY>`. Missing/wrong bearer → **401** (asserted in `tests/api.test.ts`, incl. the fail-closed sweep test "除 /health 外所有已注册路由缺 bearer 一律 401").

## GET /health
- 200 `{"ok": true}` — no auth.

## POST /jobs
Request (new form):
```json
{ "taskType": "ma-scan", "input": { "keyword": "锂电池" } }
```
Request (legacy, still accepted → diligence):
```json
{ "companyName": "示例公司", "notes": "产能" }
```
Per-task input contracts (from `src/tasks/*.ts` validateInput):
- `diligence`: `{company: string(≤100, required), notes?: string}`
- `investor-tracking`: `{names: string|string[] (1–20 entries), period?: string}`
- `ma-scan`: `{keyword: string(≤100, required)}`
- `pe-portfolio`: `{fund: string(≤100, required)}`
- `ic-memo`: `{target: string(≤100, required), dealContext?: string(≤2000)}`
- `industry-chain`: `{industry: string(≤80, required)}`

Responses:
- 201 `{"jobId": "<uuid>"}`
- 400 `{"error": "未知任务类型：bogus"}` (unknown taskType)
- 400 `{"error": "<per-task validation message>"}` (bad input, e.g. blank company)

## GET /jobs (`?taskType=` optional)
- 200:
```json
{ "jobs": [ { "id": "<uuid>", "company": "示例公司", "taskType": "diligence",
  "status": "queued", "stage": null, "progress": 0, "createdAt": "2026-01-01T00:00:00.000Z" } ] }
```
`status ∈ queued|running|done|failed`; newest-first, limit 50.

## GET /jobs/:id
- 200: summary above + `"notes": null, "error": null, "updatedAt": "…"`.
- 404 `{"error": "任务不存在"}`.

## GET /jobs/:id/report
- 200 `text/html` full report document.
- 404 `{"error":"任务不存在"}` (no job) / 404 `{"error":"报告缺失"}` (done but no report row).
- 409 `{"error":"报告尚未生成"}` (status ≠ done).

## POST /pitch
Request:
```json
{ "material": "项目资料全文…", "instruction": "突出增长", 
  "currentDeck": { "title": "…", "subtitle": "…", "slides": [] } }
```
(`material` required unless `currentDeck`+`instruction` both present — iterate mode.)
- 200 Deck:
```json
{ "title": "封面主标题", "subtitle": "一句话定位",
  "slides": [ { "title": "页标题", "bullets": ["要点1","要点2"], "notes": "可选" } ] }
```
- 400 `{"error":"请提供项目资料 material"}` / 503 `{"error":"pitch 未配置"}` (no primary LLM) / 502 `{"error":"<message>"}`.

## POST /dcf
Request: `{"company": "示例公司"}`
- 200 `DcfResponse` (`src/dcf/index.ts` §A contract) plus `html`:
```json
{ "company": "示例公司", "ticker": "", "currency": "CNY", "asOf": "2026-07-25",
  "decomposition": { "revenueLines": [{"name":"主营","baseRevenue":1000,"cagr":0.1,"note":""}],
    "costStructure": { "grossMarginPct":0.3,"sgaPct":0.1,"rdPct":0.05,"sbcPct":0.01,
      "daPct":0.04,"capexPct":0.05,"wcPctOfRev":0.02,"taxRate":0.15,"note":"" } },
  "assumptions": { "wacc":0.09,"terminalG":0.03,"forecastYears":10,
    "sharesDiluted":1000,"netDebt":0,"exitEvEbitda":12,"currencyUnit":"亿" },
  "forecast": [ { "year":1,"revenue":1100,"ebit":220,"nopat":187,"da":44,"capex":55,
    "dWc":2,"sbc":11,"ebitda":264,"fcff":174,"fcffAdj":163,"fcfExSbc":163 } ],
  "valuation": { "fcff": {"ev":0,"equity":0,"perShare":0,"pvExplicit":0,"pvTerminal":0,"terminalPctEv":0},
    "ebitda": {}, "adjusted": {}, "exSbc": {},
    "rangePerShare": {"min":0,"median":0,"max":0} },
  "sensitivity": { "rowLabel":"WACC","colLabel":"g","rows":[],"cols":[],"grid":[[]] },
  "narrative": "…", "warnings": [], "html": "<html>…</html>" }
```
- 400 `{"error":"请提供公司名 company"}` / 503 `{"error":"dcf 未配置"}` / 502 `{"error":"估值生成失败"|<msg>}`.

## POST /dcf/recompute
Request: `{"company":"示例公司", "assumptions": { …flat DcfAssumptions… }}`
- 200: same DcfResponse+html shape (deterministic, no LLM; company defaults to `（自定义假设）`).
- 400 `{"error":"请提供 assumptions 假设对象"}` / 502 `{"error":"重算失败"|<msg>}`.

## POST /search
Request: `{"query": "示例查询", "intent": "news"}` (`intent ∈ news|authoritative|context|general`, optional).
- 200:
```json
{ "results": [ { "title": "…", "url": "https://example.com", "snippet": "…" } ] }
```
Result items may also carry `sourceType`, `domain`, `date` (SearchResult type). Unconfigured search or provider throw → 200 `{"results":[]}` (non-fatal, `tests/search-route.test.ts`).

## POST /fresh-data
Request: `{"entity": "示例公司", "fields": ["财报"]}`
- 200:
```json
{ "entity": "示例公司", "asOf": "2026-07-25",
  "facts": [ { "field": "最新财报", "value": "营收 X 亿",
    "source": { "title": "…", "url": "https://example.com/x.PDF", "domain": "example.com" } } ] }
```
Unconfigured search → 200 with `entity:""` echo absent and `facts: []` (`tests/api.test.ts`, `tests/fresh-data.test.ts`; search errors are swallowed → empty facts).

## Error contract summary

| Code | Where | Meaning |
|---|---|---|
| 400 | /jobs, /pitch, /dcf, /dcf/recompute | validation failure, `{error}` JSON in Chinese |
| 401 | every guarded route | missing/wrong bearer (hono bearerAuth default body) |
| 404 | /jobs/:id, /jobs/:id/report | job or report missing |
| 409 | /jobs/:id/report | job not `done` yet |
| 502 | /pitch, /dcf, /dcf/recompute | downstream LLM/compute failure |
| 503 | /pitch, /dcf | primary LLM not configured |
| 502/503 | portal proxy layer | backend unreachable / RESEARCH_BACKEND_URL+key unset |
| 429 | portal /api/search only | search quota exhausted (portal-side, never reaches backend) |
