// WP-29 修复（独立识别的 release-integrity gap）：已发布迁移的**字节级**
// SHA-256 不可变性测试。基线哈希是对定稿父提交 fa1c97de31488137555fe23a4c4437
// 89bfb8d806 上的原始字节（git show 的 blob，无任何语义归一化）计算的字面值。
// 任何字节改动 —— 哪怕一个空格、换行或注释 —— 都会改变哈希并在此 fail-closed。

import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const migrationsDir = resolve(__dirname, "../supabase/migrations");

/** fa1c97d 定稿字节的 SHA-256（raw bytes，无归一化）。后续定稿迁移逐项追加，恰好 28 个条目。 */
const FROZEN_HASHES: Record<string, string> = {
  // Finance Lab v2 candidate migrations; 0001–0026 released bytes remain unchanged.
  "0027_finance_lab_calculations.sql": "1ca1115d62b6bb74a44210c84cd79c88ee04d53089b45ba29b7195e27bd35108",
  "0028_finance_lab_research.sql": "b492a5df33f76f67eeb44a5dfc422eb26ace1d2a903593edefce75e779f125ad",
  "0026_finance_company_update.sql": "26a38f81ca9218cf09e7d42226c09d29d492268d90b3980715d17c9cba18b3cf",
  "0025_finance_portfolio_review.sql": "d3f3dd5577e1ce1c8b2da17093a54b114f3aad3b810d088c37a9aa990e881a76",
  "0001_identity_access.sql": "e4ac44ba6bc05099ffd4d71bb8d0c39be7d39ae3af49f8166ee41390aaa413ad",
  "0002_seed_entitlements.sql": "a8eda10c38ea29767dd9d1d8de182de66e744cfa7d3b301292a4bd0c1e45481d",
  "0003_signup_trigger.sql": "dbe1a45591fe11700a8dc542953c430172007ac0420b2b9251ea4d71d2efdc48",
  "0004_memory.sql": "819a2e6e600cdaaceb3d540acc481344e62dc022c566c10b3b3b01de2d510a86",
  "0005_access_system.sql": "ae8feff46e18645591454a4bab85aebf3517d2824c5d266fa616763d08b03fe2",
  "0006_policy_hardening.sql": "49b37418387551699011cad003dcc481883bebd17f0a0d6b17091098b4a9adc5",
  "0007_model_runs.sql": "4f87bfdc0d547df2f6c6dc9131ea0b4b39891713e07991a37d85575e41ba1f0e",
  "0008_model_runs_expected_version.sql": "e1e56805d92d928584d33927b86e97f997dfea538c2b2f128cacbbd8bc989c09",
  "0009_model_run_history_replay.sql": "c872dc498ac91caeba5bafc34205f4fcf1e1a75898a8a148d5a59e410ce27a48",
  "0010_model_run_skill_context.sql": "a90abf3f2e6d29564019d4361bafcf0a31f8438720f33781fafe9a5154e6dc10",
  "0011_blth_dcf_1_1_0.sql": "c9165a371d14a50ed4bf6a18013dab3dcbbac327b7bfdd318714f667dad88be8",
  "0012_valuation_model_core_0_9_0.sql": "2e1782df9b0f364cb4ab2d6772f33a67587b13a836bdfe704f435b998fb7a065",
  "0013_valuation_model_core_0_10_0.sql": "60c2c8b62af3f2be7ffc7e39dbe5e5f214c8a5d9d57792b34abb8418e49ba6ba",
  // WP-2B persistence：0014 已定稿（与 aad31b1 定稿字节一致的原始字节哈希）。
  "0014_cxmt_double_band_1_0_0.sql": "9f8adc36126b09665dc514b0153cee0d57dbdc35c2f64fd655962d0f09bfc058",
  // WP-2C/0015 已定稿（e5fc191 提交基线）。0016 尚未发布：WP-2E 三值逻辑
  // 失闭修复（jsonb_typeof 类型守卫 / COALESCE 成员 / 显式状态枚举）与
  // `->>` boolean/number 文本强转的元素级 string 守卫重定基线；
  // 0001-0015 基线不受影响。
  "0015_buffett_workflow_runs.sql": "cc3304fc468dc8c8ad5aaa78626bebfccaca68289b09defd2d4f5bcdf3aedb23",
  "0016_buffett_model_run_handoff.sql": "3f86d2198cf77c1d27f745798af7470e7cc392d0decfae10bd565160f6ec33ca",
  // 成员活动审计：只存身份、路径、粗粒度资源与时间，不存输入内容或浏览器指纹。
  "0017_usage_events.sql": "d6f2e132c1362bba38966e0be9fb05bd42fb503bbaf50353d1bf7da40f1b4399",
  // 0018 仅修复 live PostgreSQL 42702；此前 17 个哈希逐字保留。
  "0018_buffett_transition_conflict_target.sql": "a58c435cf7a5379f5e8f34089db52ad9c6353c19516c34a66c51686dcccbef7f",
  "0019_buffett_permanent_revision_conflict.sql": "d0ecaadbb71bbc98aa4ed72c79b9256e3960d4cd093795ea6fc632ed2f08c7c3",
  "0020_trial_run_events.sql": "225c7022dfdea9871a470239b3369e0584cf1d89e6f198f47fdeb15f14d3f525",
  "0021_finance_trading_comps.sql": "32beec5e5c59ab73ab7776034647f67927d6818e3bbabc435dd8777822ef6965",
  "0022_finance_company_onepager.sql": "190f796d4a34abe34f67bc07232b3b07e9959ea81f89126ff68e857e12357838",
  "0023_finance_three_statement.sql": "809eb4db6325ac70605ce15460747b39fea0e49c8f8ae5469f5b506a331586e9",
  "0024_finance_financial_facts.sql": "06086252b2cab7f1d698dca919b380dde4b2caa3d3321952b8dcafb1eb8ba766",
};

function sha256RawBytes(path: string): string {
  // 关键：以 Buffer（原始字节）读取 —— 不做 UTF-8 规范化、行尾归一化或任何
  // 语义处理，哈希的就是磁盘上的字节。
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("迁移 0001-0028 字节级 SHA-256 不可变（历史基线保持不变）", () => {
  it("基线恰好枚举 28 个迁移文件名（无缺失、无多余条目）", () => {
    expect(Object.keys(FROZEN_HASHES)).toHaveLength(28);
    const names = Object.keys(FROZEN_HASHES).sort();
    expect(names.slice(0, 4).map((n) => n.slice(0, 4))).toEqual(["0001", "0002", "0003", "0004"]);
    expect(names).toEqual([
      "0001_identity_access.sql",
      "0002_seed_entitlements.sql",
      "0003_signup_trigger.sql",
      "0004_memory.sql",
      "0005_access_system.sql",
      "0006_policy_hardening.sql",
      "0007_model_runs.sql",
      "0008_model_runs_expected_version.sql",
      "0009_model_run_history_replay.sql",
      "0010_model_run_skill_context.sql",
      "0011_blth_dcf_1_1_0.sql",
      "0012_valuation_model_core_0_9_0.sql",
      "0013_valuation_model_core_0_10_0.sql",
      "0014_cxmt_double_band_1_0_0.sql",
      "0015_buffett_workflow_runs.sql",
      "0016_buffett_model_run_handoff.sql",
      "0017_usage_events.sql",
      "0018_buffett_transition_conflict_target.sql",
      "0019_buffett_permanent_revision_conflict.sql",
      "0020_trial_run_events.sql",
      "0021_finance_trading_comps.sql",
      "0022_finance_company_onepager.sql",
      "0023_finance_three_statement.sql",
      "0024_finance_financial_facts.sql",
      "0025_finance_portfolio_review.sql",
      "0026_finance_company_update.sql",
      "0027_finance_lab_calculations.sql",
      "0028_finance_lab_research.sql",
    ]);
    // 每个基线哈希都是 64 位十六进制字面值。
    for (const hash of Object.values(FROZEN_HASHES)) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("迁移目录中的基线文件无缺失（无多余 .sql）", () => {
    const onDisk = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
    expect(Object.keys(FROZEN_HASHES).every((name) => onDisk.includes(name))).toBe(true);
    expect(onDisk.filter((f) => !(f in FROZEN_HASHES))).toEqual([]);
  });

  it("每个基线文件的原始字节 SHA-256 与其定稿冻结哈希完全一致", () => {
    for (const [name, frozen] of Object.entries(FROZEN_HASHES)) {
      const actual = sha256RawBytes(resolve(migrationsDir, name));
      expect(actual, `${name} bytes diverged from its frozen release`).toBe(frozen);
    }
  });
});
