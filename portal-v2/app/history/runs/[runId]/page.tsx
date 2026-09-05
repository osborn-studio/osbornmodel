import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth-server";
import { RunDetailView } from "@/components/runs/RunDetailView";

export const dynamic = "force-dynamic";

export default async function RunDetailPage({ params }: { params: Promise<{ runId: string }> }) {
  const user = await currentUser();
  const { runId } = await params;
  if (!user) redirect(`/login?from=/history/runs/${encodeURIComponent(runId)}`);
  return (
    <main className="mx-auto max-w-[980px] px-6 py-8 pb-16">
      <Link href="/history" className="mb-4 inline-block text-[12px] text-[var(--muted)]">← 返回运行历史</Link>
      <RunDetailView
        runId={runId}
        admin={user.role === "admin"}
        eventsEnabled={process.env.FINANCE_TRIAL_EVENTS_ENABLED === "true"}
        replayEnabled={process.env.RUN_REPLAY_ENABLED === "true"}
      />
    </main>
  );
}
