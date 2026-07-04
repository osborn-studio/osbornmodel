import Link from "next/link";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import LogoutButton from "@/components/LogoutButton";
import PitchStudio from "@/components/PitchStudio";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function PitchPage() {
  const access = await pageAccess("model", "pitch");
  if (!access.ok) return <Upsell need="model" tier={access.tier} />;
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <div className="flex items-center gap-4">
            <Link href="/" style={{ color: "var(--muted)", fontSize: 14 }}>返回首页</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>项目介绍 PPT 自动生成</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>Pitch Deck 工作室</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          粘贴或上传项目资料，模型自动提炼为 8-12 页结构化幻灯片（封面 / 概述 / 市场 / 方案 / 亮点 / 财务 / 团队 / 结论）。
          可在线预览、一键打印为 PDF，并通过对话式调整指令反复迭代。
        </p>
        <PitchStudio />
      </main>
    </>
  );
}
