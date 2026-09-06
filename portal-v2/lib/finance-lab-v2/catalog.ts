/** Additional, bounded Finance Lab capabilities. This is not the frozen v1 trial enum. */
export const EXTENDED_SKILLS = [
  { id: 'equity.dcf-workbook', title: 'DCF 估值工作簿', kind: 'calculation', group: 'valuation', purpose: '用逐年自由现金流、折现率和永续增长率计算企业价值及股权价值。', boundary: '使用提交的 FCFF；不自动预测、不获取实时股价、不生成原生 Excel 工作簿。', exercise: '先运行教学样例，再提高折现率。其他假设不变时，估值应下降；同时检查现金、债务与股权价值桥。' },
  { id: 'finance.sensitivity-analysis', title: '敏感性分析', kind: 'calculation', group: 'valuation', purpose: '在同一套 DCF 现金流上比较折现率与永续增长率的情景矩阵。', boundary: '只比较显式输入的参数；增长率不能达到或超过折现率。', exercise: '改变中间档折现率，再运行，检查对应情景列与基准估值；不合法情景应提示原因。' },
  { id: 'equity.candlestick-analysis', title: 'K 线分析', kind: 'calculation', group: 'valuation', purpose: '计算提交价格序列的收益、均线、波动和最大回撤。', boundary: '只分析提交的有日期 OHLC 数据；技术统计不是买卖信号。', exercise: '修改最后一个交易日的收盘价，同时保持其在最高价与最低价之间，再检查收益与均线变化。' },
  { id: 'finance.macro-tracker', title: '宏观跟踪', kind: 'calculation', group: 'data', purpose: '保留宏观数据的观察期、发布时间与修订版本，区分变化和修订。', boundary: '仅比较已提交且在截止时间前可知的数据；不自动抓取宏观数据库。', exercise: '更改同一观察期的修订值，检查修订差额；把发布时间移到截止时间之后，应被阻止。' },
  { id: 'equity.stock-monitoring', title: '个股监控', kind: 'calculation', group: 'company', purpose: '对已提交的价格观察应用阈值规则，回看哪些观察触发条件。', boundary: '本次运行是按需规则模拟，不订阅实时行情、不发送提醒、不下单。', exercise: '提高监控阈值并重跑，检查触发次数是否变化，核对每条触发对应的观察时间。' },
  { id: 'equity.stock-analysis', title: '个股分析', kind: 'research', group: 'valuation', purpose: '从业务、财务质量及反面证据建立可证伪的个股判断。', boundary: '不凭空生成目标价或买卖建议。', exercise: '在材料中补入现金转化恶化的反面证据，检查报告是否修正原有论点并引用该材料。' },
  { id: 'research.industry-onepager', title: '行业一页纸', kind: 'research', group: 'company', purpose: '用有范围和来源的材料形成精简的行业经济概览。', boundary: '可打印 HTML，不保证物理单页；不会补造行业龙头名单。', exercise: '改变市场范围或加入不同口径的数据，检查报告是否拒绝直接比较不一致的数字。' },
  { id: 'research.company-deep-report', title: '公司深度报告', kind: 'research', group: 'company', purpose: '把经营驱动、现金质量、资本需求和治理证据连接起来。', boundary: '缺少治理资料不等于治理风险已排除。', exercise: '补入与收入增长相矛盾的现金流证据，检查驱动分析与风险是否随之改变。' },
  { id: 'research.industry-deep-report', title: '行业深度报告', kind: 'research', group: 'company', purpose: '分析供需、产能、价值分配及产业链中的风险传导。', boundary: '区分产能、出货和装机；不自动证明因果关系。', exercise: '在需求增长材料之外加入产能扩张材料，检查报告是否重新评估稀缺性与价格压力。' },
  { id: 'research.initiating-coverage', title: '首次覆盖报告', kind: 'research', group: 'company', purpose: '建立有日期的事实基线、预测假设和后续可检查的研究论点。', boundary: '始终待人工审核，不代替投研审批或公开发布。', exercise: '移除预测或估值所需输入，检查报告是否明确保留缺口，而不是生成目标价。' },
  { id: 'research.industry-commentary', title: '行业点评', kind: 'research', group: 'company', purpose: '沿事件、经营约束、成本价格和企业敞口分析行业变化。', boundary: '直接披露与推断分别标示。', exercise: '加入会打断传导链的替代供给证据，检查报告是否提出反例而非只复述事件。' },
  { id: 'research.earnings-commentary', title: '业绩点评', kind: 'research', group: 'statements', purpose: '比较实际、同期、预期与指引，再检查原研究论点。', boundary: '公司指引不是市场预期；不同期间或口径不能强行对比。', exercise: '把预期材料改成公司指引，检查报告是否停止将其称为“超预期”基准。' },
  { id: 'research.event-commentary', title: '事件点评', kind: 'research', group: 'company', purpose: '建立事件时间线并区分已发生变化与条件情景。', boundary: '股价与事件同期变化不证明因果。', exercise: '加入公告后的反面事实，检查时间线、业务影响与待确认事项是否更新。' },
  { id: 'research.value-chain-report', title: '产业链报告', kind: 'research', group: 'company', purpose: '比较产业节点与替代方案，寻找有证据的经营瓶颈。', boundary: '企业角色与收入敞口必须有材料支持。', exercise: '加入瓶颈环节的替代工艺或扩产材料，检查结论是否重新比较约束。' },
  { id: 'research.thematic-report', title: '专题研究', kind: 'research', group: 'company', purpose: '检验主题变化如何通过真实收入、订单或投资影响企业。', boundary: '名称沾边不等于已有业务敞口。', exercise: '删除某企业的主题收入证据，检查它是否从直接受益者降为待验证或可选敞口。' },
  { id: 'research.policy-report', title: '政策研究', kind: 'research', group: 'data', purpose: '逐项比较政策版本、适用范围、生效时间及经营影响。', boundary: '用户提交的文件真实性未认证；节选缺失不证明条款已废止，不构成法律意见。', exercise: '给出两版存在差异的条款，检查变更表是否同时引用前后版本，并保留实施不确定性。' },
  { id: 'research.macro-report', title: '宏观报告', kind: 'research', group: 'data', purpose: '结合指标口径和数据版本形成有条件的宏观解释。', boundary: '修订不等于增长，单个指标不足以支持全面方向判断。', exercise: '提交同一观察期的两个版本，检查报告是否把差额称为修订而不是新增经济增长。' },
  { id: 'research.industry-strategy', title: '行业策略', kind: 'research', group: 'company', purpose: '比较行业材料覆盖，并按用户明确给定的评分、权重与情景组织研究排序。', boundary: '用户假设下的研究排序不是投资吸引力评级、收益预测或组合权重；未提供的评分与约束不会自动补齐。', exercise: '调整材料中的需求与估值权重，核对条件排序是否变化；再删去一项必要评分，确认该项显示不可计算。' },
  { id: 'research.diligence-report', title: '尽职调查报告', kind: 'research', group: 'company', purpose: '建立问题树、证据冲突、重要风险和有针对性的补件清单。', boundary: '不宣称尽调已完成；审计、法律问题仍需专业人员复核。', exercise: '添加两份对同一事项说法冲突的材料，检查冲突登记和解决该问题的补件请求。' },
] as const;
export type ExtendedSkill = typeof EXTENDED_SKILLS[number];
export type ExtendedSkillId = ExtendedSkill['id'];
export const extendedSkill = (id: string): ExtendedSkill | undefined => EXTENDED_SKILLS.find(s => s.id === id);
export const isResearchSkill = (id: string) => extendedSkill(id)?.kind === 'research';
export const researchTaskType = (id: string) => `finance-lab:${id}`;
export const isFinanceLabTask = (value: unknown): value is string => typeof value === 'string' && value.startsWith('finance-lab:');
export function extendedEnabled(id: string, env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const skill = extendedSkill(id);
  if (!skill) return false;
  const flag = skill.kind === 'calculation' ? 'FINANCE_LAB_V2_CALCULATIONS_ENABLED' : 'FINANCE_LAB_V2_RESEARCH_ENABLED';
  return env[flag] === 'true' && env.RUN_PERSISTENCE_ENABLED === 'true' && env.RUN_HISTORY_ENABLED === 'true' && env.FINANCE_TRIAL_EVENTS_ENABLED === 'true' && (skill.kind !== 'calculation' || env.RUN_REPLAY_ENABLED === 'true');
}
