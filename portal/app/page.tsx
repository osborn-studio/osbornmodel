import Link from "next/link";
import { listModels } from "@/lib/engine/registry";
import LogoutButton from "@/components/LogoutButton";

export const dynamic = "force-dynamic";

export default function PortalHome() {
  const models = listModels();
  return (
    <main className="max-w-5xl mx-auto px-5 py-8">
      <header className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: "var(--primary)" }}>
            RE-Fund-AI · 承销测算门户
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            登录保护 · 多模型黑匣子计算引擎 · 计算仅在服务端执行
          </p>
        </div>
        <LogoutButton />
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {models.map((m) => (
          <Link
            key={m.id}
            href={`/models/${m.id}`}
            className="block rounded-xl bg-white p-5 shadow-sm transition hover:shadow-md"
            style={{ border: "1px solid var(--border)" }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{m.name}</h2>
              <span
                className="text-[11px] rounded-full px-2 py-0.5"
                style={{ background: "#eef2f8", color: "var(--primary)" }}
              >
                {m.currency}
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
              {m.description}
            </p>
            <div className="mt-4 text-sm font-medium" style={{ color: "var(--primary)" }}>
              打开 →
            </div>
          </Link>
        ))}
      </div>

      <p className="mt-10 text-xs" style={{ color: "var(--muted)" }}>
        新增模型只需在 <code>lib/engine/models/</code> 下新增目录并在 registry 注册，无需改动 API 与前端框架。
      </p>
    </main>
  );
}
