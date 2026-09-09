import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { assertEntitled, AccessError } from "@/lib/auth-server";
import { loadExperiences } from "@/lib/experience/server";
import FinanceLab from "@/components/finance-lab/FinanceLab";
import EarningsQuality from "@/components/earnings-quality/EarningsQuality";
export const dynamic = "force-dynamic";
export default async function SkillWorkspace({
  params,
  searchParams,
}: {
  params: Promise<{ skillId: string }>;
  searchParams: Promise<{ runId?: string; mode?: string }>;
}) {
  const [{ skillId }, query, skills] = await Promise.all([
    params,
    searchParams,
    loadExperiences(),
  ]);
  const skill = skills.find((s) => s.id === skillId && s.family === "finance");
  if (!skill) notFound();
  const quality =
    skillId === "finance.earnings-interpretation" && query.mode === "quality";
  let state = skill.state;
  if (quality) {
    try {
      await assertEntitled("skill", "finance.earnings-interpretation");
      state = "ready";
    } catch (error) {
      if (error instanceof AccessError && error.status === 401)
        redirect("/login");
      if (error instanceof AccessError) state = "locked";
      else throw error;
    }
  }
  if (state !== "ready")
    return (
      <main className="workspace-unavailable">
        <section>
          <p className="experience-kicker">SKILL PLAYGROUND</p>
          <h1>{skill.title}</h1>
          <p>{skill.description}</p>
          <h2>{state === "locked" ? "需要授权" : "暂未开放"}</h2>
          <p>
            {state === "locked"
              ? "当前账号尚未获得这项能力的使用权限。请联系管理员，为账户开通对应能力后再试用。"
              : "这项能力暂未开放试用。你可以返回目录，选择已经开放的相近能力。"}
          </p>
          <Link href="/account">查看账户</Link>
          <Link href={`/?category=${skill.category}`}>浏览相近能力 →</Link>
        </section>
      </main>
    );
  const runId =
    typeof query.runId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      query.runId,
    )
      ? query.runId
      : undefined;
  return (
    <>
      {skillId === "finance.earnings-interpretation" && (
        <div className="mx-auto max-w-[1320px] px-6">
          <nav aria-label="财报解读模式" className="workspace-modes">
            <Link
              href={skill.route}
              aria-current={!quality ? "page" : undefined}
            >
              标准解读
            </Link>
            <Link
              href={`${skill.route}?mode=quality`}
              aria-current={quality ? "page" : undefined}
            >
              财报质量
            </Link>
          </nav>
        </div>
      )}
      {quality ? (
        <EarningsQuality />
      ) : (
        <FinanceLab
          key={skillId}
          initialSkill={skillId}
          initialRunId={runId}
          enabledSkills={[skillId]}
          allowedSkills={[skillId]}
        />
      )}
    </>
  );
}
