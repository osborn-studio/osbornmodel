export default function DimensionCard({
  name,
  score,
  max,
  evidence,
  hint,
  analyzed,
}: {
  name: string;
  score: number;
  max: number;
  evidence: string;
  hint?: string;
  analyzed: boolean;
}) {
  const ratio = max > 0 ? score / max : 0;
  return (
    <article
      aria-label={`${name} ${score}/${max}`}
      className="rounded-[12px] border border-[var(--border)] bg-white p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-[13px] font-semibold">{name}</h4>
        <span className="num text-[13px] font-semibold text-[var(--ink)]">
          {score}/{max}
        </span>
      </div>
      <div
        className="mt-2 h-[6px] overflow-hidden rounded-full bg-[#eef2f7]"
        role="progressbar"
        aria-valuenow={score}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={`${name}得分`}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.round(ratio * 100)}%`, background: "var(--blue)" }}
        />
      </div>
      <p className="mt-2 text-[12px] leading-5 text-[var(--muted)]">
        {analyzed ? evidence : "待分析"}
      </p>
      {analyzed && hint ? (
        <p className="mt-1 text-[12px] leading-5 text-[#8a6212]">{hint}</p>
      ) : null}
    </article>
  );
}
