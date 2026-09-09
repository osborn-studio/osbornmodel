import { currentUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { MyWork } from "@/components/memory/MyWork";
import { RunHistory } from "@/components/runs/RunHistory";
import { listModels } from "@/lib/engine/registry";
import { FINANCE_LAB_MODELS } from '@/lib/runs/finance-lab-routing';

// 操作记录页：SSR 门禁（未登录跳登录）。admin 由 /api/history 返回全量视图，其他人仅本人。
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/history");
  return (
    <main className="mx-auto" style={{ maxWidth: 1000, padding: "34px 24px 60px" }}>
      <div className="mb-5">
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 26, marginTop: 8 }}>
          {user.role === "admin" ? "运行审计" : "我的运行历史"}
        </h1>
        <p className="mt-3 text-[13px] leading-7 text-[var(--muted)]">查看已保存的云端输入、结果与来源。浏览器本地工具和财报质量模式的输出，请在各自工作区导出保存。</p>
      </div>
      {process.env.RUN_HISTORY_ENABLED === "true" ? (
        <RunHistory
          admin={user.role === "admin"}
          models={[...listModels(), ...FINANCE_LAB_MODELS].map(({ id, name }) => ({ id, name }))}
        />
      ) : (
        <p className="rounded-xl border border-[var(--border)] bg-white p-4 text-[12px] text-[var(--muted)]">可复现运行历史尚未启用。</p>
      )}
      <details className="mt-6 rounded-xl border border-[var(--border)] bg-white p-4">
        <summary className="cursor-pointer text-[13px] font-semibold text-[var(--navy)]">旧操作记录（不可复现）</summary>
        <p className="mb-3 mt-2 text-[11px] text-[var(--muted)]">旧记录缺少模型版本、输入输出哈希与来源证据，不会被推断或伪造为可重放记录。</p>
        <MyWork />
      </details>
    </main>
  );
}
