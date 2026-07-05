import { currentUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { MyWork } from "@/components/memory/MyWork";

// 我的工作页：SSR 门禁（未登录跳登录），内容由客户端组件按需拉取 /api/history。
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/history");
  return (
    <main style={{ maxWidth: 720, margin: "8vh auto", fontFamily: "system-ui" }}>
      <h1>我的工作</h1>
      <MyWork />
    </main>
  );
}
