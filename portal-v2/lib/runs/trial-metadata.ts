import { TrialRunSchema, type TrialRun } from "@/lib/playground/trial-contract";
import type { RunDetail } from "./history";

/** F1–F6 may store financeTrial in the existing immutable runtime_manifest.
 * Read only after the existing owner/admin history authorization has succeeded.
 * Legacy rows have no financeTrial; never infer their mode or provenance.
 */
export function readTrialMetadata(run: Pick<RunDetail, "id" | "userId" | "skillId" | "status" | "runtimeManifest">): TrialRun | null {
  if (run.runtimeManifest.financeTrial === undefined) return null;
  const trial = TrialRunSchema.parse(run.runtimeManifest.financeTrial);
  if (trial.runId !== run.id || trial.memberId !== run.userId || trial.skillId !== run.skillId ||
      (trial.outcome.status === "succeeded") !== (run.status === "succeeded")) {
    throw new Error("TRIAL_HISTORY_BINDING_MISMATCH");
  }
  return trial;
}
