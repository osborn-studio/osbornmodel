import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import PitchStudio from "@/components/PitchStudio";

export const dynamic = "force-dynamic";

export default async function PitchPage() {
  const access = await pageAccess("model", "pitch");
  if (!access.ok) return <Upsell tier={access.tier} />;
  return (
    <>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>项目介绍 PPT 自动生成</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>项目介绍演示</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          粘贴或上传项目资料，模型自动提炼为 8-12 页结构化幻灯片（封面 / 概述 / 市场 / 方案 / 亮点 / 财务 / 团队 / 结论）。
          可在线预览、一键打印为 PDF，并通过对话式调整指令反复迭代。
        </p>
        <PitchStudio />
      </main>
    </>
  );
}
