# RE-Fund-AI v2 — 设计系统（Claude Design 产出）

高保真 HTML 稿：[`01-login.html`](01-login.html) · [`02-portal.html`](02-portal.html) · [`03-workbench.html`](03-workbench.html)
风格定位：**机构金融（institutional fintech）**——克制、数据优先、可信赖。已用 Claude `taste-skill` 校正 AI 设计偏差。

## 色板
| token | 值 | 用途 |
|---|---|---|
| navy（品牌） | `#1f3864` | 主色、Hero、按钮 |
| navy-2 | `#2e5a9e` | 渐变末端 |
| blue（强调） | `#2e75b6` | 单一强调色、图表 |
| ink | `#0f1b30` | 正文 |
| bg | `#f4f6fb` | 浅冷灰背景 |
| line | `#e4e9f1` | 描边/分隔 |
| pos / neg / gold | `#1f7a4d` / `#b23a48` / `#9a7117` | 涨/跌/提示 |
| heatmap | `#fbd9d3 → #dcebf9 → #9cc6ea → #2e75b6` | 敏感性梯度 |

单一强调色（蓝），饱和度受控；**禁** AI 紫/霓虹/纯黑。深色登录页 + 浅色应用页。

## 字体
- UI/正文：**IBM Plex Sans**（机构、专业、中文回退 PingFang SC）。
- 所有数字：**IBM Plex Mono**（`tabular-nums`，对齐）。
- 标题用字重 + 紧字距（`tracking-tight`）建立层级，而非巨号。无衬线；仪表盘禁衬线。

## 关键屏与组件
1. **登录**：左品牌叙事 + 右玻璃卡表单；底部活体状态点。
2. **门户**：不对称栅格（MSM 跨两列 + 其余 2 列 + 新增模型虚线卡）；模型卡含币种 chip、要点 pill、关键指标条、悬停上浮。
3. **工作台**：`340px 输入面板 | 结果` 两栏。
   - 输入：按 group 折叠（General/Cost/Sale&Exit/Capital/Tax），单位内嵌，GST 开关。
   - 结果：**Hero KPI**（navy 渐变 + 网格纹，杠杆 IRR 60.4%）+ KPI 卡 + 次级指标条；
     现金流（SVG 柱+累计线 + 月度表）；敏感性热力图（蓝色梯度表）；五级利润瀑布（投资人/开发商堆叠条）；口径警示条。

## 交互与性能
- 反馈：`:active` 轻微下压（`translateY(1px) scale(.99)`）；卡片悬停 `cubic-bezier(.16,1,.3,1)` 上浮。
- 仅动画 `transform`/`opacity`；无 `h-screen`（用 `min-h-[100dvh]`）；移动端单列回退。
- 无表情符号；图标用内联 SVG（stroke 1.6–1.8）。

> 编码阶段（Claude Code）以本系统重写 `portal-v2/` 前端；图表沿用自绘 SVG/CSS（零图表依赖）。
