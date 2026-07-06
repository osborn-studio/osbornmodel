/* 可打印的幻灯片预览区（从 components/PitchStudio.tsx 逐字提取，纯展示组件，无状态/无副作用）。 */

import type { Deck } from "@/lib/models/pitch/types";

export function DeckPreview({ deck }: { deck: Deck }) {
  return (
    <div id="pitch-print" style={{ marginTop: 28 }}>
      <div className="pitch-slide rounded-[18px]" style={{ background: "var(--surface)", border: "1px solid var(--border)", padding: "44px 40px", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)", marginBottom: 18 }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>封面</div>
        <h2 className="font-semibold tracking-tight" style={{ fontSize: 34, margin: "12px 0 10px" }}>{deck.title}</h2>
        {deck.subtitle && <p style={{ color: "var(--muted)", fontSize: 17, lineHeight: 1.6 }}>{deck.subtitle}</p>}
      </div>
      {deck.slides.map((s, i) => (
        <div key={i} className="pitch-slide rounded-[18px]" style={{ background: "var(--surface)", border: "1px solid var(--border)", padding: "40px", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)", marginBottom: 18 }}>
          <div className="flex items-baseline justify-between" style={{ marginBottom: 18 }}>
            <h3 className="font-semibold tracking-tight" style={{ fontSize: 24 }}>{s.title}</h3>
            <span className="num" style={{ color: "var(--muted)", fontSize: 13 }}>{i + 1} / {deck.slides.length}</span>
          </div>
          <ul style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {s.bullets.map((b, j) => (
              <li key={j} className="flex gap-3" style={{ fontSize: 16, lineHeight: 1.6 }}>
                <span style={{ color: "var(--blue)", fontWeight: 700 }}>·</span>
                <span>{b}</span>
              </li>
            ))}
          </ul>
          {s.notes && (
            <p className="pitch-no-print" style={{ marginTop: 18, paddingTop: 14, borderTop: "1px dashed var(--border)", color: "var(--muted)", fontSize: 13, lineHeight: 1.6 }}>
              演讲备注：{s.notes}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
