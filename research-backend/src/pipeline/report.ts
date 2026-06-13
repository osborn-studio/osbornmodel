import type { Entity } from "./entity";
import type { SectionDraft } from "./research";
import type { VerifyResult } from "./verify";

export interface ReportInput {
  entity: Entity;
  company: string;
  notes?: string;
  sections: Array<SectionDraft & { verify: VerifyResult }>;
  generatedAt: string;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 仅放行 http/https 链接为可点击锚点；其他 scheme（javascript:/data: 等）的不可信 URL
 *  渲染为纯文本，杜绝来源 URL 触发的存储型 XSS（来源 URL 来自搜索/LLM，不可信）。 */
function safeLink(url: string, text: string): string {
  let ok = false;
  try {
    const proto = new URL(url).protocol;
    ok = proto === "http:" || proto === "https:";
  } catch {
    ok = false;
  }
  return ok ? `<a href="${esc(url)}">${esc(text)}</a>` : `${esc(text)}（${esc(url)}）`;
}

/** 极简 Markdown 渲染：先整体转义，再处理 ##/###、**bold**、- 列表、引用与段落。 */
export function mdToHtml(md: string): string {
  const lines = esc(md).split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push("</ul>"); inList = false; } };
  for (const raw of lines) {
    const line = raw.trim();
    const inline = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    if (!line) { closeList(); continue; }
    if (line.startsWith("### ")) { closeList(); out.push(`<h5>${inline(line.slice(4))}</h5>`); }
    else if (line.startsWith("## ")) { closeList(); out.push(`<h4>${inline(line.slice(3))}</h4>`); }
    else if (line.startsWith("# ")) { closeList(); out.push(`<h4>${inline(line.slice(2))}</h4>`); }
    else if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inline(line.slice(2))}</li>`);
    } else if (line.startsWith("&gt; ")) { closeList(); out.push(`<blockquote>${inline(line.slice(5))}</blockquote>`); }
    else { closeList(); out.push(`<p>${inline(line)}</p>`); }
  }
  closeList();
  return out.join("\n");
}

const BADGE: Record<VerifyResult["status"], { label: string; bg: string; fg: string }> = {
  verified: { label: "已校验", bg: "#e8f5ee", fg: "#1f7a4d" },
  "low-confidence": { label: "低置信", bg: "#fdf3e3", fg: "#9a6a12" },
  conflicting: { label: "数据冲突", bg: "#fdeaea", fg: "#a13030" },
  missing: { label: "缺失", bg: "#eef0f4", fg: "#5a6678" },
};

export function assembleReport(input: ReportInput): string {
  const { entity, sections } = input;
  const verifiedCount = sections.filter((s) => s.verify.status === "verified").length;
  const allCitations = sections.flatMap((s) => s.citations);
  const seen = new Set<string>();
  const citations = allCitations.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));

  const sectionHtml = sections
    .map((s) => {
      const b = BADGE[s.verify.status];
      return `
      <section>
        <h3><span class="idx">${s.idx}</span> ${esc(s.title)}
          <span class="badge" style="background:${b.bg};color:${b.fg}">${b.label}</span></h3>
        ${s.verify.notes ? `<p class="verify-note">复核：${esc(s.verify.notes)}</p>` : ""}
        <div class="body">${mdToHtml(s.draftMd)}</div>
      </section>`;
    })
    .join("\n");

  const citationHtml = citations.length
    ? `<section><h3>来源附录</h3><ol class="cites">${citations
        .map((c) => `<li>${safeLink(c.url, c.title)}</li>`)
        .join("")}</ol></section>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>尽调报告 · ${esc(entity.canonicalName)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  :root { --navy:#1f3864; --muted:#5a6678; --border:#dfe5ee; }
  * { box-sizing: border-box; }
  body { font-family: "Source Han Sans SC","Noto Sans CJK SC","PingFang SC",sans-serif;
         color:#1c2533; max-width:210mm; margin:0 auto; padding:24px; line-height:1.75; font-size:13.5px; }
  .cover { border-bottom:3px solid var(--navy); padding-bottom:18px; margin-bottom:26px; }
  .cover .kicker { font-size:11px; letter-spacing:.16em; text-transform:uppercase; color:var(--navy); font-weight:600; }
  .cover h1 { font-size:24px; margin:8px 0 4px; }
  .cover .meta { color:var(--muted); font-size:12.5px; }
  .cover .summary-line { margin-top:10px; font-size:13px; }
  .notice { background:#fdf3e3; border:1px solid #f3e2bd; border-radius:8px; padding:8px 12px; margin-top:10px; font-size:12.5px; color:#9a6a12; }
  section { margin-bottom:24px; break-inside:avoid-page; }
  h3 { font-size:16px; border-left:4px solid var(--navy); padding-left:10px; margin:0 0 8px; }
  h4 { font-size:14px; margin:14px 0 6px; } h5 { font-size:13px; margin:12px 0 4px; }
  .idx { display:inline-block; min-width:1.4em; color:var(--navy); }
  .badge { font-size:11px; border-radius:999px; padding:2px 10px; margin-left:8px; vertical-align:2px; font-weight:500; }
  .verify-note { color:var(--muted); font-size:12px; margin:0 0 6px; }
  .body p { margin:6px 0; } .body ul { margin:6px 0; padding-left:20px; }
  blockquote { border-left:3px solid #e3b15c; background:#fdf8ef; margin:8px 0; padding:6px 12px; color:#7a5a17; }
  .cites { font-size:12px; color:var(--muted); padding-left:20px; } .cites a { color:#2e75b6; word-break:break-all; }
  footer { border-top:1px solid var(--border); margin-top:28px; padding-top:10px; font-size:11.5px; color:var(--muted); }
</style>
</head>
<body>
  <div class="cover">
    <div class="kicker">RE-Fund-AI · 公司智能尽调</div>
    <h1>${esc(entity.canonicalName)}</h1>
    <div class="meta">生成日期 ${esc(input.generatedAt)}
      ${entity.ticker ? `· ${esc(entity.ticker)}` : ""}
      ${entity.website ? `· ${esc(entity.website)}` : ""}
      · 置信总评：${verifiedCount}/${sections.length} 段已校验</div>
    <div class="summary-line">${esc(entity.summary)}</div>
    ${input.notes ? `<div class="meta">研究侧重：${esc(input.notes)}</div>` : ""}
    ${entity.ambiguous && entity.note ? `<div class="notice">⚠ 主体歧义：${esc(entity.note)}</div>` : ""}
  </div>
  ${sectionHtml}
  ${citationHtml}
  <footer>本报告由 AI 研究 Agent 联网检索生成并经第二模型交叉校验，标注「低置信 / 数据冲突 / 缺失」的内容请人工复核后再用于投资决策。</footer>
</body>
</html>`;
}
