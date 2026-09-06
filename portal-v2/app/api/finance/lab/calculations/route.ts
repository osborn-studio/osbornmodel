import { assertEntitled } from "@/lib/auth-server";
import { consumeRunRateLimit, serverOwnerRunHistory, serverRunStore, serverTrialEventStore } from "@/lib/runs/server";
import { createCalculationHandlers } from "@/lib/finance-lab-v2/server/http";
import { calculationsEnabled } from "@/lib/finance-lab-v2/server/flags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const handlers = createCalculationHandlers({
  authorize: skillId => assertEntitled("skill", skillId),
  enabled: calculationsEnabled,
  consumeRate: consumeRunRateLimit,
  history: serverOwnerRunHistory,
  store: serverRunStore,
  events: serverTrialEventStore,
});
export const GET = handlers.GET;
export const POST = handlers.POST;
