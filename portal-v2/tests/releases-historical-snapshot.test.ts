// WP-23（第三轮修复，reviewer blocker B）：历史 release 行快照 / 深度相等测试。
//
// releases.json 中 0.10.0 之前的**全部七行**（BLTH 1.0.0/1.1.0、MSM、DC-IDC、
// logistics、income、Core 0.9.0）必须与 d0ce623 发布清单逐字段深度相等——
// 唯一允许的差异是 valuation-model-core@0.9.0 的 lifecycle status
// active → retired。任何其它字段（digest / sharedEngineDigest / sourceCommitSha /
// changelog / releasedAt / verificationMaturity / schema 版本 / supersedes）
// 被改写都会在此 fail-closed，防止历史发布身份再次被就地重写。

import { describe, expect, it } from "vitest";
import manifest from "@/lib/engine/releases.json";

type ReleaseRow = (typeof manifest.releases)[number];

/** d0ce623（0.10.0 发布前基线）的七行历史 release 快照（逐字段钉住）。 */
const D0_RELEASES: ReleaseRow[] = [
  {
    "modelId": "blth-dcf",
    "version": "1.0.0",
    "status": "retired",
    "supersedes": null,
    "verificationMaturity": {
      "excel_verified": 3,
      "characterization": 0,
      "invariant_only": 5,
      "uncovered": 3
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-07-12",
    "changelog": "Initial versioned release (PROVISIONAL value — pending owner B1). Excel-golden revenue engine (±5% vs v6.38.xlsx); DCF valuation outputs invariant-only."
  },
  {
    "modelId": "blth-dcf",
    "version": "1.1.0",
    "status": "active",
    "supersedes": "1.0.0",
    "verificationMaturity": {
      "excel_verified": 3,
      "characterization": 0,
      "invariant_only": 5,
      "uncovered": 3
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:b7bc1b205a3444c21e3f08ff106158608b63d4409970af39628d8cafd7621b80",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-08-20",
    "changelog": "Review-fix hardening release (WP-28 remediation). Additive audit layer on top of 1.0.0: cross-field validation with typed error codes (WACC_NOT_GREATER_THAN_G / SHARES_NOT_POSITIVE), layered source/engine/run AuditChecks, lineage-aware source golden anchor (default-baseline only; not-run on scenario overrides), five-indication contribution evidence, terminal-share warning. Numeric outputs are byte-identical to 1.0.0 goldens; results additionally carry checks/structuredWarnings/contributions/sources. 1.0.0 remains immutable and replayable via the frozen legacy result-shape projection (replay routes by stored version)."
  },
  {
    "modelId": "msm",
    "version": "0.9.0",
    "status": "active",
    "supersedes": null,
    "verificationMaturity": {
      "excel_verified": 4,
      "characterization": 5,
      "invariant_only": 0,
      "uncovered": 4
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:000dfcdb781c9551631ebceda75587b86d59286ed20e71677f81182443395a50",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-07-12",
    "changelog": "Initial versioned release (PROVISIONAL value — pending owner B1). Cost scalars Excel-verified; headline return metrics characterization-only (diverge up to ~29% from spec targets)."
  },
  {
    "modelId": "dc-idc",
    "version": "0.9.0",
    "status": "active",
    "supersedes": null,
    "verificationMaturity": {
      "excel_verified": 0,
      "characterization": 0,
      "invariant_only": 9,
      "uncovered": 2
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:0fe3e68bad8754338447842598d527f23f765385f21ce7e207e8a6cf7081988a",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-07-12",
    "changelog": "Initial versioned release (PROVISIONAL value — pending owner B1). No Excel golden truth (源真值 Excel 未提供); invariants + calibrated baseline only."
  },
  {
    "modelId": "logistics-dev-core",
    "version": "0.9.0",
    "status": "active",
    "supersedes": null,
    "verificationMaturity": {
      "excel_verified": 1,
      "characterization": 1,
      "invariant_only": 5,
      "uncovered": 5
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:4d02dcff52dfb992d1349d63d7db46cf3a2a2d18614197b9cc067fb66a4e02d7",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-07-12",
    "changelog": "Initial versioned release (PROVISIONAL value — pending owner B1). total_dev_cost Excel-replicated; stab_yoc rent driver reverse-calibrated → characterization; documented directional deviation on op-partner post-promote MOIC."
  },
  {
    "modelId": "income-hold",
    "version": "0.9.0",
    "status": "active",
    "supersedes": null,
    "verificationMaturity": {
      "excel_verified": 0,
      "characterization": 10,
      "invariant_only": 0,
      "uncovered": 0
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:29fb3b303d8da18d715a5f55e21765c67a691849ebc44452fc77320fb72d85d4",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-07-12",
    "changelog": "Initial versioned release (PROVISIONAL value — pending owner B1). Activated at 0.9.0 on a characterization suite (NOT Excel-verified, ADR-004) covering all 10 outputs — the activation floor for a 0.9.x model."
  },
  {
    "modelId": "valuation-model-core",
    "version": "0.9.0",
    "status": "active",
    "supersedes": null,
    "verificationMaturity": {
      "excel_verified": 0,
      "characterization": 11,
      "invariant_only": 0,
      "uncovered": 0
    },
    "inputSchemaVersion": "1.0.0",
    "outputSchemaVersion": "1.0.0",
    "engineArtifactDigest": "sha256:aec892a2c5fb22b621e455d2578d5bd7f72be7b1a4175133db2589003256545b",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f",
    "releasedAt": "2026-08-20",
    "changelog": "Initial characterization release (0.9.0): generic FCFF DCF engine abstracted from valuation-workbench generic-dcf seven-sheet template. Assumption-driven and statement-FCFF input modes, mid-year discounting + Gordon terminal, EV→equity→per-share, constructive balance/cash-bridge deltas (0 by construction), WACC>g and finite-input rejection. Source workbook balance-sheet check failure surfaced as a non-blocking warning only. NOT Excel-verified (ADR-004)."
  }
]
;

const CURRENT_BY_KEY = new Map(
  manifest.releases.map((r) => [`${r.modelId}@${r.version}`, r]),
);

// fa1c97d（CXMT 1.0.0 发布前父提交）的完整 8 行发布清单：在上面的 7 行 d0ce623
// 历史快照之外，还包括 valuation-model-core@0.10.0（WP-23 发布行）。所有 8 行
// 与当前 releases.json 逐字段、按序深度相等 —— 不允许任何字段（含 status）漂移。
const FA1_RELEASES: ReleaseRow[] = [
  ...D0_RELEASES.map((r) =>
    r.modelId === "valuation-model-core" && r.version === "0.9.0"
      ? { ...r, status: "retired" as const }
      : r,
  ),
  {
    "modelId": "valuation-model-core",
    "version": "0.10.0",
    "status": "active",
    "supersedes": "0.9.0",
    "verificationMaturity": {
      "excel_verified": 0,
      "characterization": 9,
      "invariant_only": 4,
      "uncovered": 0
    },
    "inputSchemaVersion": "1.1.0",
    "outputSchemaVersion": "1.1.0",
    "engineArtifactDigest": "sha256:42a5cc184a1694b017fb5726791b9dda38d3919839a84aa465ecacee3b264a39",
    "sharedEngineDigest": "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
    "sourceCommitSha": "4dfb1a21d7c4601d4a047c82b50d2cc0dc30a3a9",
    "releasedAt": "2026-08-20",
    "changelog": "Genuine three-statement release (0.10.0, WP-23 second repair): engine-side explicit balance-sheet / cash-flow roll-forward (working capital, PP&E roll-forward, retained earnings, cash, explicit revolver draw / no sweep), opening balances validated fail-closed, engine.bs_balance and engine.cash_bridge independently computed from both sides. Statement mode now accepts six explicit statement component series (first-class Core-local text-series field contract, shared engine types unchanged; FCFF/revenue/EBIT/D&A/CapEx/ΔWC) with internal FCFF consistency validation and delivers the same truthful schedules — the 0.9.0 'statement scope limited' caveat no longer applies. WACC×g sensitivity is part of the versioned output (clamped to declared bounds, null cells where WACC≤g). Assumption-mode default DCF numbers are economically equivalent to 0.9.0 (EV/equity/perShare byte-identical on the default vector). New input/output schema versions 1.1.0. 0.9.0 remains registered/retired and byte-for-byte replayable via frozen-0.9.0.ts. NOT Excel-verified (ADR-004)."
  }
];

describe("完整 pre-CXMT 清单 — fa1c97d 快照（8 行，含 Core 0.10.0，逐字段、按序深度相等）", () => {
  it("快照覆盖全部 8 行（0.10.0 之前 + Core 0.10.0），无遗漏", () => {
    expect(FA1_RELEASES).toHaveLength(8);
    expect(new Set(FA1_RELEASES.map((r) => `${r.modelId}@${r.version}`)).size).toBe(8);
  });

  it("releases.json 前 8 行与 fa1c97d 完全一致（值、顺序、字段全等）；第 9 行为 cxmt-double-band@1.0.0", () => {
    expect(manifest.releases).toHaveLength(9);
    expect(manifest.releases.slice(0, 8)).toEqual(FA1_RELEASES);
    const ninth = manifest.releases[8]!;
    expect(ninth.modelId).toBe("cxmt-double-band");
    expect(ninth.version).toBe("1.0.0");
  });

  it("8 行历史发布无一行被遗漏地存在于当前清单（按 key 深度复查，双保险）", () => {
    for (const historical of FA1_RELEASES) {
      const key = `${historical.modelId}@${historical.version}`;
      const current = CURRENT_BY_KEY.get(key);
      expect(current, `${key} 行缺失`).toBeDefined();
      expect(current).toEqual(historical);
    }
  });
});

describe("历史 release 行 — d0ce623 快照深度相等（唯一允许：Core 0.9 status → retired）", () => {
  it("快照覆盖全部七行历史发布（0.10.0 之前）", () => {
    expect(D0_RELEASES).toHaveLength(7);
    // WP-29 起 +valuation 0.10.0 + cxmt-double-band 1.0.0：8 历史行 + 新 cxmt 行。
    expect(manifest.releases).toHaveLength(9);
  });

  for (const historical of D0_RELEASES) {
    const key = `${historical.modelId}@${historical.version}`;
    it(`${key} 与 d0ce623 逐字段相等（status 除外，若为 Core 0.9.0）`, () => {
      const current = CURRENT_BY_KEY.get(key);
      expect(current, `${key} 行缺失`).toBeDefined();
      const allowedStatusTransition =
        historical.modelId === "valuation-model-core" &&
        historical.version === "0.9.0" &&
        historical.status === "active" &&
        current!.status === "retired";
      expect({ ...current, status: historical.status }).toEqual(historical);
      if (!allowedStatusTransition) {
        expect(current!.status).toBe(historical.status);
      }
    });
  }

  it("全部历史行的 sharedEngineDigest 为 d0 共享引擎摘要 6624fd7b…（未被 0.10 发布改写）", () => {
    for (const historical of D0_RELEASES) {
      expect(historical.sharedEngineDigest).toBe(
        "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
      );
      expect(CURRENT_BY_KEY.get(`${historical.modelId}@${historical.version}`)!.sharedEngineDigest).toBe(
        "sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d",
      );
    }
  });

  it("Core 0.9.0 changelog 与 d0ce623 逐字相等（无追加的退役说明）", () => {
    const d0 = D0_RELEASES.find((r) => r.modelId === "valuation-model-core" && r.version === "0.9.0")!;
    const current = CURRENT_BY_KEY.get("valuation-model-core@0.9.0")!;
    expect(current.changelog).toBe(d0.changelog);
    expect(current.changelog).not.toContain("Retired by 0.10.0");
  });
});
