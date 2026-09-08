import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import DiligencePanel from "@/components/DiligencePanel";

export const dynamic = "force-dynamic";

export default async function DiligencePage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>公司智能尽调</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>公司尽调初稿</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          输入公司名，研究 Agent 联网检索并按 7 段模板起草尽调报告（行业 / 竞争 / 业务 / 客户 / 伙伴 / 供应链 / 股东），
          第二模型交叉校验后输出 A4 可打印报告。单次任务约需数分钟，可离开本页，任务在后台继续。
        </p>
        <DiligencePanel />
      </main>
    </>
  );
}
