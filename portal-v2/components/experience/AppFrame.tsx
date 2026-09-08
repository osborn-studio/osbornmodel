"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DraftMemoryProvider } from "./DraftMemory";
import { CATEGORIES, experienceForPath } from "@/lib/experience/catalog";

import { isPublicPath } from "@/lib/access/gate";
export default function AppFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (isPublicPath(path)) return children;
  const skill = experienceForPath(path);
  const active = path.startsWith("/history")
    ? "history"
    : path.startsWith("/account") || path.startsWith("/admin")
      ? "account"
      : "explore";
  return (
    <div className="experience-app">
      <a className="skip-link" href="#workspace-content">
        跳至主要内容
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <Link
            href="/"
            className="app-wordmark"
            aria-label="OSBORN Model 首页"
          >
            <span className="app-symbol" aria-hidden="true">
              o<span>m</span>
            </span>
            <span>
              OSBORN <b>Model</b>
            </span>
          </Link>
          <nav aria-label="主导航" className="app-nav">
            {[
              ["explore", "/", "试用 Skills"],
              ["history", "/history", "我的运行"],
              ["account", "/account", "账户"],
            ].map(([id, href, label]) => (
              <Link
                key={id}
                href={href}
                aria-current={active === id ? "page" : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
          <a
            className="app-hub"
            href="https://osbornhub.com"
            target="_blank"
            rel="noopener noreferrer"
            title="在 OsbornHub 发现和获取 Skills"
          >
            OsbornHub <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>
      <div id="workspace-content" tabIndex={-1}>
        {skill && (
          <div className="workspace-context">
            <Link href={`/?category=${skill.category}`}>
              ← {CATEGORIES.find((c) => c.id === skill.category)?.title}
            </Link>
            {skill.family !== "finance" && <span>{skill.dataNote}</span>}
          </div>
        )}
        <DraftMemoryProvider>{children}</DraftMemoryProvider>
      </div>
      <footer className="app-footer">
        <span>
          OSBORN Model <span className="footer-divider">/</span> Skill
          Playground
        </span>
        <span>
          在 Model 试用，在{" "}
          <a
            href="https://osbornhub.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            Hub 获取 Skills ↗
          </a>
        </span>
      </footer>
    </div>
  );
}
