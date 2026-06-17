"use client";

import { useEffect, useRef, useState } from "react";

interface Slide {
  title: string;
  bullets: string[];
  notes?: string;
}
interface Deck {
  title: string;
  subtitle: string;
  slides: Slide[];
}

const STORAGE_KEY = "rf_pitch_deck";

export default function PitchStudio() {
  const [material, setMaterial] = useState("");
  const [instruction, setInstruction] = useState("");
  const [deck, setDeck] = useState<Deck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  // 从 localStorage 恢复上次的 deck
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setDeck(JSON.parse(raw) as Deck);
    } catch { /* 损坏数据忽略 */ }
  }, []);

  function persist(d: Deck | null) {
    setDeck(d);
    try {
      if (d) localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* 隐私模式等忽略 */ }
  }

  async function call(body: Record<string, unknown>): Promise<Deck | null> {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/pitch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "生成失败，请稍后重试");
        return null;
      }
      return (await res.json()) as Deck;
    } catch {
      setError("网络错误，请稍后重试");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    if (!material.trim()) return;
    const d = await call({ material: material.trim() });
    if (d) persist(d);
  }

  async function adjust() {
    if (!deck || !instruction.trim()) return;
    const d = await call({ material: material.trim(), instruction: instruction.trim(), currentDeck: deck });
    if (d) {
      persist(d);
      setInstruction("");
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setMaterial(String(reader.result ?? ""));
    reader.readAsText(f);
    if (fileRef.current) fileRef.current.value = "";
  }

  const input = {
    width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14,
    border: "1px solid var(--border)", background: "var(--surface)",
  } as const;
  const btn = (primary: boolean, disabled: boolean) => ({
    padding: "10px 22px", borderRadius: 10, border: "none", cursor: disabled ? "not-allowed" : "pointer",
    background: primary ? "var(--navy)" : "var(--surface)", color: primary ? "#fff" : "var(--ink)",
    boxShadow: primary ? "none" : "inset 0 0 0 1px var(--border)", opacity: disabled ? 0.55 : 1,
    fontWeight: 600, fontSize: 14,
  } as const);

  return (
    <div style={{ marginTop: 28 }}>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #pitch-print, #pitch-print * { visibility: visible; }
          #pitch-print { position: absolute; inset: 0; margin: 0; }
          .pitch-slide { page-break-after: always; box-shadow: none !important; border: none !important;
            width: 100%; height: 100vh; display: flex; flex-direction: column; justify-content: center; }
          .pitch-no-print { display: none !important; }
        }
      `}</style>

      {/* 输入区 */}
      <div className="pitch-no-print rounded-[18px] p-6"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
        <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>粘贴项目资料 *</label>
        <textarea style={{ ...input, minHeight: 160, resize: "vertical", fontFamily: "inherit" }}
          value={material} onChange={(e) => setMaterial(e.target.value)}
          placeholder="把商业计划、项目说明、要点等粘贴到这里；或上传 .txt / .md 文件…" />
        <div className="flex items-center gap-3" style={{ marginTop: 14 }}>
          <button type="button" style={btn(true, busy || !material.trim())} disabled={busy || !material.trim()} onClick={() => void generate()}>
            {busy ? "生成中…" : "生成幻灯片"}
          </button>
          <button type="button" style={btn(false, busy)} disabled={busy} onClick={() => fileRef.current?.click()}>上传 .txt / .md</button>
          <input ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" onChange={onFile} style={{ display: "none" }} />
          {deck && (
            <button type="button" style={btn(false, false)} onClick={() => window.print()}>打印 / 导出 PDF</button>
          )}
          {deck && (
            <button type="button" style={{ ...btn(false, false), marginLeft: "auto", color: "#a13030" }} onClick={() => persist(null)}>清空</button>
          )}
        </div>
        {error && <p style={{ color: "#a13030", fontSize: 13, marginTop: 10 }}>{error}</p>}
      </div>

      {/* 预览区 */}
      {deck && (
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
      )}

      {/* 调整指令 */}
      {deck && (
        <div className="pitch-no-print rounded-[18px] p-6" style={{ marginTop: 10, background: "var(--surface)", border: "1px solid var(--border)" }}>
          <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>调整指令</label>
          <div className="flex gap-3">
            <input style={input} value={instruction} onChange={(e) => setInstruction(e.target.value)}
              placeholder="如：把市场页改得更聚焦中国市场，并新增一页融资计划"
              onKeyDown={(e) => { if (e.key === "Enter") void adjust(); }} />
            <button type="button" style={btn(true, busy || !instruction.trim())} disabled={busy || !instruction.trim()} onClick={() => void adjust()}>
              {busy ? "应用中…" : "应用调整"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
