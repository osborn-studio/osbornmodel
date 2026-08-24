"use client";

/**
 * WP-13：共享审计 Tabs（规格 §3.4 中部：摘要/预测/估值/敏感性/校验/来源）。
 *
 * 实现 WAI-ARIA Tabs 模式：tablist + roving tabindex + 方向键/Home/End。
 * 组件只做展示与焦点管理，不读取引擎数据、不做任何计算。
 */
import { useId, useState, type ReactNode } from "react";
import { nextSelectedIndex } from "./shared";

export interface AuditTabDefinition {
  id: string;
  label: string;
  content: ReactNode;
}

export function AuditTabs({ label, tabs }: { label: string; tabs: AuditTabDefinition[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const baseId = useId();

  if (tabs.length === 0) return null;
  const visible = Math.min(activeIndex, tabs.length - 1);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const next = nextSelectedIndex(event.key, visible, tabs.length);
    if (next === null) return;
    event.preventDefault();
    setActiveIndex(next);
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className="flex flex-wrap gap-2"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab, index) => {
          const active = index === visible;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={active}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveIndex(index)}
              className="rounded-[9px] px-3 py-2 text-[12px] font-semibold transition"
              style={{
                color: active ? "#fff" : "var(--navy)",
                background: active ? "var(--navy)" : "#fff",
                border: `1px solid ${active ? "var(--navy)" : "var(--border)"}`,
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab, index) =>
        index === visible ? (
          <section
            key={tab.id}
            role="tabpanel"
            id={`${baseId}-panel-${tab.id}`}
            aria-labelledby={`${baseId}-tab-${tab.id}`}
            tabIndex={0}
            className="mt-4 min-w-0"
          >
            {tab.content}
          </section>
        ) : null,
      )}
    </div>
  );
}
