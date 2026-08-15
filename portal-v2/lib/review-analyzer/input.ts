import type { ReviewInput } from "./types";

const BODY_HEADERS = new Set([
  "review", "reviewbody", "reviewcontent", "reviewtext", "body", "text", "content", "comment",
  "评价正文", "商品评价正文", "评论内容", "评价", "内容", "正文",
]);
const RATING_HEADERS = new Set(["rating", "score", "star", "stars", "评分", "星级", "打分"]);
const DATE_HEADERS = new Set(["date", "time", "reviewdate", "日期", "时间"]);

function normalizedHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]/g, "");
}

function rating(value: string): number | undefined {
  const normalized = value.trim();
  if (!normalized) return undefined;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 5) {
    throw new Error("CSV 评分必须在 1-5 之间");
  }
  return parsed;
}

function csvRows(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const text = source.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index++; }
      else quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(field); field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index++;
      row.push(field); field = "";
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
    } else {
      field += character;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

function column(headers: string[], candidates: Set<string>): number {
  return headers.findIndex((header) => candidates.has(normalizedHeader(header)));
}

export function parseReviewCsv(source: string): ReviewInput[] {
  const rows = csvRows(source);
  if (rows.length < 2) throw new Error("CSV 至少需要表头和两条评论");
  const headers = rows[0];
  const bodyIndex = column(headers, BODY_HEADERS);
  if (bodyIndex < 0) throw new Error("CSV 中找不到评论内容列");
  const ratingIndex = column(headers, RATING_HEADERS);
  const dateIndex = column(headers, DATE_HEADERS);
  const reviews = rows.slice(1).flatMap((row) => {
    const text = (row[bodyIndex] ?? "").trim();
    if (text.length < 3) return [];
    const parsedRating = ratingIndex < 0 ? undefined : rating(row[ratingIndex] ?? "");
    const date = dateIndex < 0 ? "" : (row[dateIndex] ?? "").trim();
    return [{ text: text.slice(0, 1000), ...(parsedRating === undefined ? {} : { rating: parsedRating }), ...(date ? { date: date.slice(0, 50) } : {}) }];
  });
  return reviews.slice(0, 60);
}

export function parseReviewText(source: string): ReviewInput[] {
  return source.split(/\r?\n/).flatMap((line) => {
    const value = line.trim();
    if (!value) return [];
    const matched = value.match(/^([1-5](?:\.0)?)\s*(?:\||\t|,)\s*(.+)$/);
    if (matched) return [{ text: matched[2].trim().slice(0, 1000), rating: Number(matched[1]) }];
    return [{ text: value.slice(0, 1000) }];
  }).filter((review) => review.text.length >= 3).slice(0, 60);
}
