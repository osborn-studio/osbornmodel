import { savedUpdate, UpdateError } from '@/lib/finance-kernels/company-update/runtime';
import { companyUpdateEnabled } from '@/lib/playground/finance-flags';
import {portfolioReviewEnabled} from '@/lib/playground/finance-flags';
import {isReviewSkill,reviewSkillForModel} from '@/lib/finance-kernels/portfolio-review/schema';
import {savedReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import { isFactSkill, factSkillForModel } from "@/lib/finance-kernels/financial-facts/schema";
import { savedFacts } from "@/lib/finance-kernels/financial-facts/runtime";
import { financialFactsEnabled } from "@/lib/playground/finance-flags";
import { savedForecast } from "@/lib/finance-kernels/three-statement/runtime";
import "server-only";
import { assertEntitled } from "@/lib/auth-server";
import { savedOnePager, validateReferences } from "@/lib/finance-kernels/company-onepager/runtime";
import { tradingCompsEnabled, companyOnepagerEnabled, threeStatementEnabled } from "@/lib/playground/finance-flags";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SupabaseRunStore } from "./supabase-store";
import { SupabaseRunHistoryStore } from "./history-store";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * The single service-role composition boundary for reproducible run records.
 * Request routes receive only the narrow RunStore port and never handle the
 * service-role client or credential-bearing Supabase client directly.
 */
export function serverRunStore(): SupabaseRunStore {
  return new SupabaseRunStore(supabaseAdmin());
}

/** Owner reads stay on the cookie-bound authenticated client so RLS is a second boundary. */
export async function serverOwnerRunHistory(): Promise<SupabaseRunHistoryStore> {
  return new SupabaseRunHistoryStore(await supabaseServer());
}

/** Admin cross-owner reads exist only behind purpose-audited database RPCs. */
export function serverAdminRunHistory(): SupabaseRunHistoryStore {
  return new SupabaseRunHistoryStore(supabaseAdmin());
}

const RUN_RATE_LIMITS = {
  submit: { limit: 30, windowSeconds: 60 },
  list: { limit: 120, windowSeconds: 60 },
  detail: { limit: 120, windowSeconds: 60 },
  replay: { limit: 10, windowSeconds: 60 },
} as const;

export type RunRateAction = keyof typeof RUN_RATE_LIMITS;

/** Fail closed if the atomic server-side counter cannot be consumed. */
export async function consumeRunRateLimit(userId: string, action: RunRateAction): Promise<boolean> {
  const bound = RUN_RATE_LIMITS[action];
  const { data, error } = await supabaseAdmin().rpc("consume_run_api_rate_limit", {
    p_user_id: userId,
    p_action: action,
    p_limit: bound.limit,
    p_window_seconds: bound.windowSeconds,
  });
  if (error || typeof data !== "boolean") throw new Error("run rate limit unavailable");
  return data;
}

/** Read authorization uses owner RLS; only the server may append trusted events. */
export async function serverTrialEventStore(): Promise<import("./trial-events").TrialEventStore> {
  const history = await serverOwnerRunHistory();
  return {
    async getOwn(userId, runId) {
      const run = await history.getOwn(userId, runId);
      if (run?.skillId === "equity.trading-comps") {
        await assertEntitled("skill", "equity.trading-comps");
        if (!tradingCompsEnabled()) throw new Error("FINANCE_TRADING_COMPS_DISABLED");
      }
      if (run?.skillId === "research.company-onepager") {
        await assertEntitled("skill", "research.company-onepager");
        if (!companyOnepagerEnabled()) throw new Error("FINANCE_COMPANY_ONEPAGER_DISABLED");
        const saved = await savedOnePager(run, userId);
        await validateReferences(saved.input, userId, (owner, id) => history.getOwn(owner, id));
      }
      if (run?.skillId === "finance.three-statement-forecast") {
        await assertEntitled("skill", "finance.three-statement-forecast");
        if (!threeStatementEnabled()) throw new Error("FINANCE_THREE_STATEMENT_DISABLED");
        await savedForecast(run, userId);
      }
      const factSkill = run && (factSkillForModel(run.modelId) ?? (isFactSkill(run.skillId) ? run.skillId : null));
      if (run && factSkill) {
        await assertEntitled("skill", factSkill);
        if (!financialFactsEnabled(factSkill)) throw new Error("FINANCIAL_FACTS_DISABLED");
        await savedFacts(run, userId, factSkill);
      }
      const reviewSkill=run && (reviewSkillForModel(run.modelId) ?? (isReviewSkill(run.skillId)?run.skillId:null));
      if(run && reviewSkill){await assertEntitled('skill',reviewSkill);if(!portfolioReviewEnabled(reviewSkill))throw Error('PORTFOLIO_REVIEW_DISABLED');await savedReview(run,userId,reviewSkill);}
      if(run && (run.modelId==='finance-company-update'||run.skillId==='research.company-update')){
        if(run.modelId!=='finance-company-update'||run.skillId!=='research.company-update')throw new UpdateError(404,'Run not found');
        await assertEntitled('skill','research.company-update');
        if(!companyUpdateEnabled())throw new Error('COMPANY_UPDATE_DISABLED');
        await savedUpdate(run,userId,(owner,id)=>history.getOwn(owner,id));
      }
      return run;
    },
    getBaselineOwn: (userId, runId) => history.getOwn(userId, runId),
    async append(event) {
      const { error } = await supabaseAdmin().from("trial_run_events").insert({
        id: event.eventId, run_id: event.runId, user_id: event.actorId,
        kind: event.payload.kind, payload: event.payload, created_at: event.occurredAt,
      });
      if (error) throw new Error("TRIAL_EVENT_WRITE_FAILED");
    },
  };
}
