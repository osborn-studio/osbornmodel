import { CompsError } from '@/lib/finance-kernels/trading-comps/runtime';
import { OnePagerError } from '@/lib/finance-kernels/company-onepager/runtime';
import { ForecastError } from '@/lib/finance-kernels/three-statement/runtime';
import { FinanceIntegrityError, FINANCE_MODELS } from '@/lib/runs/finance-integrity';
import {UpdateError} from '@/lib/finance-kernels/company-update/runtime';
import {ReviewError} from '@/lib/finance-kernels/portfolio-review/runtime';
import { FactsError } from "@/lib/finance-kernels/financial-facts/runtime";
import { getModel } from "@/lib/engine/registry";
import { financeLabModel } from '@/lib/runs/finance-lab-routing';
import { HistoryError } from "@/lib/runs/history";
import { decodeRunCursor, type RunHistoryQuery } from "@/lib/runs/history-store";
import { privateHeaders } from "@/lib/runs/http";

const PURPOSES = new Set([
  "owner_data_inspection",
  "incident_response",
  "compliance_review",
  "reproducibility_audit",
  "support_investigation",
]);

export class HistoryRequestError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "HistoryRequestError";
  }
}

function dateBoundary(value: string | null, end: boolean): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HistoryRequestError("INVALID_DATE_FILTER", "日期筛选必须为 YYYY-MM-DD");
  }
  const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}Z`);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new HistoryRequestError("INVALID_DATE_FILTER", "日期筛选不存在");
  }
  return date.toISOString();
}

export function parseRunHistoryQuery(params: URLSearchParams): RunHistoryQuery {
  if ([...params.keys()].some(k => !['modelId', 'from', 'to', 'limit', 'cursor', 'purposeCode'].includes(k) || params.getAll(k).length !== 1)) throw new HistoryRequestError('INVALID_QUERY', 'Invalid query fields');
  const modelId = params.get("modelId");
  if (modelId && !getModel(modelId) && !financeLabModel(modelId) && !Object.values(FINANCE_MODELS).includes(modelId)) {
    throw new HistoryRequestError("MODEL_NOT_FOUND", "模型不存在");
  }
  const from = dateBoundary(params.get("from"), false);
  const to = dateBoundary(params.get("to"), true);
  if (from && to && from > to) {
    throw new HistoryRequestError("INVALID_DATE_FILTER", "起始日期不能晚于结束日期");
  }
  const limitRaw = params.get("limit");
  const limit = limitRaw === null ? 25 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new HistoryRequestError("INVALID_LIMIT", "limit 必须为 1-50 的整数");
  }
  const cursorRaw = params.get("cursor");
  const cursor = cursorRaw ? decodeRunCursor(cursorRaw) : null;
  if (cursorRaw && !cursor) {
    throw new HistoryRequestError("INVALID_CURSOR", "分页游标无效");
  }
  return { modelId, from, to, cursor, limit };
}

export function adminPurpose(params: URLSearchParams): string {
  const purpose = params.get("purposeCode") ?? "";
  if (!PURPOSES.has(purpose)) {
    throw new HistoryRequestError("PURPOSE_REQUIRED", "管理员查看必须提供有效 purposeCode");
  }
  return purpose;
}

export function validRunId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function historyErrorResponse(error: unknown, correlationId: string): Response {
  if (error instanceof CompsError || error instanceof OnePagerError || error instanceof ForecastError || error instanceof FinanceIntegrityError || error instanceof FactsError || error instanceof UpdateError || error instanceof ReviewError) return Response.json({ error: error.message, correlationId, retriable: false }, { status: error.status, headers: privateHeaders(correlationId) });
  if (error instanceof HistoryRequestError) {
    const status = error.code === "MODEL_NOT_FOUND" ? 404 : 400;
    return Response.json(
      { code: error.code, error: error.message, correlationId, retriable: false },
      { status, headers: privateHeaders(correlationId) },
    );
  }
  if (error instanceof HistoryError) {
    return Response.json(
      {
        code: error.code,
        error: error.message,
        correlationId,
        retriable: error.retriable,
        ...(error.runId ? { runId: error.runId } : {}),
      },
      { status: error.httpStatus, headers: privateHeaders(correlationId) },
    );
  }
  return Response.json(
    { code: "RUN_HISTORY_UNAVAILABLE", error: "运行历史服务暂不可用", correlationId, retriable: true },
    { status: 503, headers: privateHeaders(correlationId) },
  );
}
