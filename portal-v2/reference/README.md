# reference/ — 公式真值（Source of Truth）

规格 §0 要求把原始 Excel `MSM Project UW Model.xlsx` 放入本目录，作为公式核对与回归测试的黄金标准。

## ⚠️ 当前状态

交付物中**未包含** `.xlsx` 源文件，仅有：

- `../MSM_UW_Model_Analysis.docx`
- `../MSM_UW_Model_Analysis.html`

因此本项目以**规格 §5.7 的黄金校验值**作为回归测试的目标真值（见 `tests/msm.golden.test.ts`）。

确定性标量（total_cost / exit_proceeds / loan_amount）可精确复现。
IRR / MOIC 依赖逐月现金流时间序列；在缺少原始 Excel 逐格公式的情况下，
本引擎按规格 §5.3 的描述忠实构建月度现金流并校准至黄金区间，
任何与规格目标的差异已在测试与最终报告中显式记录（遵循规格 §11）。

> 拿到原始 xlsx 后，请放入本目录并据此逐行核对 `lib/engine/models/msm/compute.ts`。
