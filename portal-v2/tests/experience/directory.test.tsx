// @vitest-environment jsdom
import React, { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HUB_ROUTE } from "@/lib/hub-routes";
import { LAB_SKILLS } from "@/lib/finance-lab/catalog";
import {
  CATEGORIES,
  SKILL_EXPERIENCES,
  experienceForPath,
  financeDestination,
  skillDestination,
} from "@/lib/experience/catalog";
import { experienceState, type SkillCard } from "@/lib/experience/availability";
import SkillDirectory from "@/components/experience/SkillDirectory";
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (callback) => {
          window.addEventListener("popstate", callback);
          return () => window.removeEventListener("popstate", callback);
        },
        () => window.location.search,
      ),
    ),
}));
let root: Root, host: HTMLDivElement;
async function renderDirectory(skills: SkillCard[]) {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<SkillDirectory skills={skills} />));
}
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation(
    (data, title, url) => {
      replace(data, title, url);
      window.dispatchEvent(new PopStateEvent("popstate"));
    },
  );
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  vi.restoreAllMocks();
});
it("every executable baseline and finance capability appears once; the aggregate is a filter", () => {
  const expected = [
    ...Object.keys(HUB_ROUTE).filter(
      (id) => id !== "equity.auditable-valuation-workbench",
    ),
    ...LAB_SKILLS.map((s) => s.id),
  ].sort();
  expect(SKILL_EXPERIENCES.map((s) => s.id).sort()).toEqual(expected);
  expect(new Set(SKILL_EXPERIENCES.map((s) => s.route)).size).toBe(
    expected.length,
  );
  expect(
    SKILL_EXPERIENCES.every(
      (s) => s.route && CATEGORIES.some((c) => c.id === s.category),
    ),
  ).toBe(true);
  expect(skillDestination("equity.auditable-valuation-workbench")).toBe(
    "/?category=valuation",
  );
  expect(skillDestination("unknown")).toBeUndefined();
  expect(financeDestination(["finance.data-search"])).toBe(
    "/?category=finance",
  );
});
it("lists the Osborn PA demo in operations for active members without grants", async () => {
  const route = "/playground/osborn-pa-team";
  const skill = experienceForPath(route)!;
  expect(skill).toMatchObject({
    id: "osborn-pa.osborn-pa-team",
    title: "Osborn PA 团队助手",
    category: "operations",
    access: { kind: "session" },
  });
  const member = { userId: "u", role: null, status: "active" } as const;
  const state = experienceState(skill, member, [], [], {});
  expect(state).toBe("ready");
  expect(
    experienceState(skill, { ...member, status: "pending" }, [], [], {}),
  ).toBe("locked");

  window.history.replaceState(null, "", "/?category=operations&ready=1&q=ospa");
  await renderDirectory([{ ...skill, state }]);
  expect(host.querySelector(`a[href="${route}"]`)?.textContent).toContain(
    skill.title,
  );
});
it("cards keep explicit deny, lifecycle and cloud gate boundaries", () => {
  const subject = {
      userId: "u",
      role: "admin" as const,
      status: "active" as const,
    },
    skill = SKILL_EXPERIENCES.find(
      (s) => s.id === "equity.valuation-model-core",
    )!;
  const legacy = {
    resourceKind: "model",
    resourceId: "dcf",
    effect: "allow" as const,
  };
  expect(experienceState(skill, subject, [], [], {})).toBe("locked");
  expect(experienceState(skill, subject, [legacy], [], {})).toBe("ready");
  expect(
    experienceState(
      skill,
      subject,
      [legacy, { resourceKind: "skill", resourceId: skill.id, effect: "deny" }],
      [],
      {},
    ),
  ).toBe("locked");
  expect(
    experienceState(
      skill,
      { ...subject, status: "disabled" },
      [legacy],
      [],
      {},
    ),
  ).toBe("locked");
  const held = SKILL_EXPERIENCES.find(
    (s) => s.id === "research.company-deep-report",
  )!;
  expect(
    experienceState(
      held,
      subject,
      [{ resourceKind: "skill", resourceId: held.id, effect: "allow" }],
      [],
      {},
    ),
  ).toBe("unavailable");
});
it("search, category and permission filters expose one destination and no held launch link", async () => {
  const ids = [
    "finance.earnings-interpretation",
    "content.article-quality-analyzer",
    "research.company-deep-report",
  ];
  const skills = ids.map((id, i) => ({
    ...SKILL_EXPERIENCES.find((s) => s.id === id)!,
    state: (["ready", "locked", "unavailable"] as const)[i],
  })) as SkillCard[];
  await renderDirectory(skills);
  expect(host.querySelectorAll(".skill-row")).toHaveLength(2);
  expect(
    host.querySelector('a[href="/playground/research.company-deep-report"]'),
  ).toBeNull();
  const input = host.querySelector("input[type=search]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "财报");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelectorAll(".skill-row")).toHaveLength(1);
  expect(host.querySelector(".skill-row")?.getAttribute("href")).toBe(
    "/playground/finance.earnings-interpretation",
  );
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    (host.querySelector("input[type=checkbox]") as HTMLInputElement).click(),
  );
  expect(host.querySelectorAll(".skill-row")).toHaveLength(1);
  expect(window.location.search).toBe("?ready=1");
  const category = [...host.querySelectorAll("button")].find(
    (b) => b.textContent === "内容与表达",
  )!;
  category.focus();
  await act(async () => category.click());
  expect(document.activeElement).toBe(category);
  expect(host.textContent).toContain("还没有匹配的能力");
});
