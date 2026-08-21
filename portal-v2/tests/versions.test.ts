import { describe, it, expect } from "vitest";
import {
  listReleases,
  getManifest,
  getActiveRelease,
  getRelease,
  resolveModule,
  isProvisional,
} from "@/lib/engine/versions";
import { MODELS } from "@/lib/engine/registry";
import { digestModel, digestShared } from "./support/engineDigest";

const releases = listReleases();
const manifest = getManifest();

describe("releases manifest — structural invariants (AC-01)", () => {
  it("(modelId, version) 唯一", () => {
    const seen = new Set<string>();
    for (const r of releases) {
      const key = `${r.modelId}@${r.version}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it("每个 registry 模型恰有一条 active release", () => {
    for (const id of Object.keys(MODELS)) {
      const active = releases.filter((r) => r.modelId === id && r.status === "active");
      expect(active.length).toBe(1);
    }
  });

  it("verificationMaturity 四类计数之和 = 模型 output 数（active 行对齐当前 outputs；retired 行为发布时快照）", () => {
    for (const r of releases.filter((r) => r.status === "active")) {
      const m = r.verificationMaturity;
      const total = m.excel_verified + m.characterization + m.invariant_only + m.uncovered;
      const model = MODELS[r.modelId];
      expect(total).toBe(model.outputs.length);
    }
    // retired 行的计数是发布时 output 数的快照（valuation-model-core 0.9.0 = 11 个
    // 输出；0.10.0 起活模型 13 个输出，不影响 0.9.0 的历史身份）。
    const core09 = getRelease("valuation-model-core", "0.9.0")!;
    const m = core09.verificationMaturity;
    expect(m.excel_verified + m.characterization + m.invariant_only + m.uncovered).toBe(11);
  });
});

describe("releases manifest — digest recompute (AC-01/AC-02)", () => {
  it("每个 active release 的 engineArtifactDigest 与活文件重算一致", async () => {
    for (const r of releases.filter((r) => r.status === "active")) {
      expect(await digestModel(r.modelId)).toBe(r.engineArtifactDigest);
    }
  });

  it("retired 冻结 release 保留其历史 digest：与活文件重算值不同（不可变、不漂移）", async () => {
    for (const r of releases.filter((r) => r.status === "retired")) {
      expect(await digestModel(r.modelId)).not.toBe(r.engineArtifactDigest);
    }
    const frozen = getRelease("blth-dcf", "1.0.0")!;
    expect(frozen.engineArtifactDigest).toBe(
      // 0007 首发时的原始 digest（复审修复：WP-28 曾就地改写，已回滚）。
      "sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943",
    );
    expect(frozen.changelog).not.toMatch(/WP-28/);
  });

  it("active 行的 sharedEngineDigest 与 finance.ts+types.ts 重算一致；retired 行保留历史共享摘要", async () => {
    const shared = await digestShared();
    for (const r of releases.filter((r) => r.status === "active")) {
      expect(r.sharedEngineDigest).toBe(shared);
    }
    // retired 行不可改写：保留其发布时的共享摘要（0.10.0 起共享闭包含
    // textarea/text-series 字段类型，sharedEngineDigest 全量 active 行随之更新；
    // retired 的 blth-dcf@1.0.0 与 valuation-model-core@0.9.0 仍是发布时值）。
    for (const r of releases.filter((r) => r.status === "retired")) {
      expect(r.sharedEngineDigest).not.toBe(shared);
    }
  });

  it("AC-02：改动被摘要覆盖的文件一个字节即被捕获（篡改必失败）", async () => {
    const rel = getActiveRelease("income-hold")!;
    // 真实重算与清单一致（无篡改时通过）
    expect(await digestModel("income-hold")).toBe(rel.engineArtifactDigest);
    // 模拟对 compute.ts 追加一个字节——重算摘要必然不同于清单值：
    // 若真的这样改 compute.ts 而不 bump 清单，上面的 recompute 断言就会失败。
    const mutated = await digestModel("income-hold", (rel_, content) =>
      rel_.endsWith("compute.ts") ? content + "\n// mutation" : content,
    );
    expect(mutated).not.toBe(rel.engineArtifactDigest);

    // 共享引擎（types.ts）的篡改同样被 sharedEngineDigest 捕获
    const sharedMut = await digestShared((rel_, content) =>
      rel_.endsWith("types.ts") ? content + "\n// mutation" : content,
    );
    expect(sharedMut).not.toBe(rel.sharedEngineDigest);
  });
});

describe("fail-closed version resolution (ADR-002 / checker S2)", () => {
  it("active 版本解析为 live（当前活模块）", () => {
    for (const id of Object.keys(MODELS)) {
      const active = getActiveRelease(id)!;
      const res = resolveModule(id, active.version);
      expect(res.status).toBe("live");
    }
  });

  it("冻结版本（blth-dcf@1.0.0、valuation-model-core@0.9.0）解析为 frozen；其余非 active 版本 unavailable —— 绝不 fall-through 到 live", () => {
    const frozen = resolveModule("blth-dcf", "1.0.0");
    expect(frozen.status).toBe("frozen");
    expect(resolveModule("valuation-model-core", "0.9.0").status).toBe("frozen");
    expect(resolveModule("blth-dcf", "0.9.9-does-not-exist").status).toBe("unavailable");
    expect(resolveModule("valuation-model-core", "0.10.0").status).toBe("live");
  });

  it("非 active 版本（无冻结模块）解析为 unavailable —— 绝不 fall-through 到 live/frozen", () => {
    const res = resolveModule("income-hold", "0.0.1-does-not-exist");
    expect(res.status).toBe("unavailable");
    expect(res.status).not.toBe("live");
    expect(res.status).not.toBe("frozen");
    if (res.status === "unavailable") expect(res.reason).toMatch(/fail-closed/);
  });

  it("未知模型的任意版本也 unavailable", () => {
    expect(resolveModule("no-such-model", "1.0.0").status).toBe("unavailable");
  });
});

describe("owner B1/Q5 version decision (2026-07-12, FINAL)", () => {
  it("provisional 标注已随 owner 定稿移除，决策记录在 version_decision", () => {
    expect(isProvisional()).toBe(false);
    expect(typeof (manifest as { version_decision?: string }).version_decision).toBe("string");
    expect(((manifest as { version_decision?: string }).version_decision ?? "")).toMatch(/B1\/Q5/);
  });

  it("版本值 = owner 决定 + WP-23 发布（blth-dcf active=1.1.0；core active=0.10.0，0.9.0 retired），其余四个 0.9.0", () => {
    expect(getActiveRelease("blth-dcf")!.version).toBe("1.1.0");
    expect(getRelease("blth-dcf", "1.0.0")!.status).toBe("retired");
    expect(getRelease("blth-dcf", "1.1.0")!.supersedes).toBe("1.0.0");
    for (const id of ["msm", "dc-idc", "logistics-dev-core", "income-hold"]) {
      expect(getActiveRelease(id)!.version).toBe("0.9.0");
    }
    expect(getActiveRelease("valuation-model-core")!.version).toBe("0.10.0");
    expect(getRelease("valuation-model-core", "0.9.0")!.status).toBe("retired");
    expect(getRelease("valuation-model-core", "0.10.0")!.supersedes).toBe("0.9.0");
  });
});
