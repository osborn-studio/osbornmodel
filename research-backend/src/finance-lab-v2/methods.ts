/**
 * New bounded supplied-source methods, not full upstream contract parity.
 * Research doctrine inspected at stock-monitor commit 49c72dd654204251a38de06cdd85e84dde2b287d:
 * src/lib/agent/methods/{company-diligence,hiphon-pm-deepdive,industry-chain,value-chain-report,bottleneck-picker}.ts
 * src/lib/research/{update,analysis,macro-policy,publication}-contract.ts
 * We do not copy the upstream persona, mandatory recommendations, tool instructions or shape-as-quality claims.
 */
export interface ResearchMethod { title: string; obligations: string[]; method: string; rubric: string[]; analytics: 'company' | 'industry' | 'earnings' | 'event' | 'policy' | 'macro' | 'strategy'; }
export const RESEARCH_METHODS = {
  'equity.stock-analysis': {
    title: 'Stock analysis — supplied evidence', analytics: 'company',
    obligations: ['business-moat-test', 'financial-quality', 'valuation-boundary', 'thesis-counterthesis', 'falsification-watchlist'],
    method: 'Resolve the named entity from disclosures; explain who pays and why returns can persist. Test moat claims against customer concentration, cash conversion and competitive alternatives. Use computed margins/cash conversion, never invent a target price. Explain how the strongest contrary evidence changes the stock thesis; define observable invalidation, not a buy/sell instruction.',
    rubric: ['Moat is a testable mechanism, not an adjective.', 'Thesis directly uses financial quality and counterevidence.', 'Unavailable market price or valuation inputs are explicit.'],
  },
  'research.company-deep-report': {
    title: 'Company deep research', analytics: 'company',
    obligations: ['revenue-driver-tree', 'unit-economics', 'cash-and-capital-quality', 'governance-exposure', 'valuation-assumptions', 'strongest-counterargument'],
    method: 'Build a business-driver tree linking volume, price, mix and margins where disclosed. Separate business economics from accounting earnings and examine cash conversion, reinvestment needs, leverage and related parties. Identify a financially material mechanism linking operating drivers to value and stress it against contradictory evidence. Do not turn missing governance evidence into a clean bill of health.',
    rubric: ['Driver tree connects operations to financials.', 'Cash quality differs from earnings growth.', 'Governance and valuation gaps remain unresolved when undocumented.'],
  },
  'research.diligence-report': {
    title: 'Diligence issue and evidence register', analytics: 'company',
    obligations: ['entity-and-scope-resolution', 'issue-tree-findings', 'contradiction-register', 'red-flag-materiality', 'document-requests', 'professional-review-boundary'],
    method: 'Create an issue tree for ownership, customers, operations, financials, governance and disputes. For each supplied issue identify an evidenced finding, conflicting documents, potential materiality and a precise document request that would resolve it. Absence of a document is not proof that a risk is absent. Legal/audit conclusions require qualified professional review; no diligence-complete or investment rating.',
    rubric: ['A contradiction register names the incompatible claims and documents, or explicitly says none found within limited coverage.', 'Document requests resolve specific issues rather than asking for generic more data.', 'Unreviewed legal/audit matters are unresolved.'],
  },
  'research.industry-onepager': {
    title: 'Industry concise research brief', analytics: 'industry',
    obligations: ['market-boundary', 'chain-economics-snapshot', 'key-comparison', 'primary-risk-and-gap'],
    method: 'Produce a concise decision-useful market/chain overview within 650 words. Define geography, product and period first. Explain where value accrues upstream/midstream/downstream and one numeric comparison on a genuinely common basis. Prioritize the single most important constraint and missing evidence. HTML is printable but exact one-page pagination is not guaranteed.',
    rubric: ['Market scope is explicit and comparisons use the same definition.', 'The brief identifies economics rather than only drawing a chain.', 'No uncited leader list or recommendation.'],
  },
  'research.industry-deep-report': {
    title: 'Industry supply-demand and economics research', analytics: 'industry',
    obligations: ['scope-and-cycle', 'supply-demand-drivers', 'value-distribution', 'competitive-exposure-comparison', 'cross-chain-risk', 'tracking-indicators'],
    method: 'Separate demand growth from inventory/replacement effects and supply additions from usable capacity. Trace pricing power and profit distribution through upstream/midstream/downstream. Compare company exposures only on matching geographic, product and period definitions. Identify substitutes, expansion timing and feedback loops; offer conditional causal hypotheses, not proven causality.',
    rubric: ['Supply-demand discussion distinguishes capacity from shipments and installed base.', 'Profit distribution and company exposure are evidence-linked.', 'Risks have measurable indicators and direction-changing conditions.'],
  },
  'research.initiating-coverage': {
    title: 'Initiating coverage — pending human review', analytics: 'company',
    obligations: ['historical-baseline', 'forecast-assumption-bridge', 'bear-base-bull-scenarios', 'valuation-input-boundary', 'falsifiable-thesis-baseline', 'review-checklist'],
    method: 'Establish a dated historical baseline from actual facts. Keep guidance, consensus, forecasts and user assumptions separate. Explain bear/base/bull driver scenarios using supplied forecast assumptions only; absent inputs make numerical valuation unavailable. Define a thesis baseline and observable invalidation rules for future comparison. Always pending human review; no approval/publication transition or target allocation.',
    rubric: ['Historical facts never contain forecast values.', 'Scenarios change concrete operating assumptions instead of changing sentiment.', 'Thesis has observable invalidation conditions, with no simulated approval.'],
  },
  'research.industry-commentary': {
    title: 'Industry event transmission commentary', analytics: 'event',
    obligations: ['baseline-and-event-delta', 'direct-transmission-edge', 'inferred-transmission-edge', 'affected-company-observations', 'counterexample-and-watch'],
    method: 'Contrast the supplied industry baseline with the event. Trace event → operating constraint → pricing/cost/capacity → company exposure. Label disclosed direct effects separately from inferred edges and identify which link could fail. Coincident asset returns cannot establish causality. Do not merely repeat the event announcement.',
    rubric: ['At least one transmission chain distinguishes disclosed fact from inference.', 'Affected companies require actual exposure evidence.', 'A counterexample could break the proposed transmission.'],
  },
  'research.earnings-commentary': {
    title: 'Earnings bridge and thesis commentary', analytics: 'earnings',
    obligations: ['actual-consensus-prior-bridge', 'operating-driver-explanation', 'cash-and-oneoff-quality', 'guidance-vs-consensus', 'prior-thesis-impact'],
    method: 'Use actual/consensus/prior computations with same period, unit, currency and accounting basis. Guidance is never consensus. A lower expense can be favorable but arithmetic delta alone is not beat/miss. Explain volume/price/mix and one-offs only where evidenced. Test the supplied prior thesis against new evidence; without prior thesis, thesis-change assessment is unavailable.',
    rubric: ['The earnings bridge does not compare mismatched periods or post-release consensus.', 'Guidance and consensus remain distinct.', 'Thesis impact references an actual supplied prior thesis or is unavailable.'],
  },
  'research.event-commentary': {
    title: 'Company event chronology and scenarios', analytics: 'event',
    obligations: ['source-linked-chronology', 'baseline-change', 'business-impact-scenarios', 'counterevidence', 'noncausal-market-context'],
    method: 'Build a chronology of confirmed dated events within the research cutoff. Explain the delta from the supplied company baseline. Separate confirmed operational change from conditional business/thesis scenarios and identify disconfirming evidence. Price moves are coincident observations, never event attribution without a supplied causal study.',
    rubric: ['Chronology obeys cutoff and separates publication from event time.', 'Business scenarios explain mechanisms and falsifiers.', 'No unsupported causal inference from asset returns.'],
  },
  'research.value-chain-report': {
    title: 'Value-chain constraints and bottleneck research', analytics: 'industry',
    obligations: ['terminal-demand-definition', 'node-edge-value-map', 'constraint-comparison', 'bottleneck-crosscheck', 'company-role-matrix', 'substitution-falsifier'],
    method: 'Derive the chain from supplied documents, then ask where doubled demand would first fail. Compare capacity, technology, licensing, customer lock-in, supply concentration and capital intensity. Evaluate substitutes and expansion lead times before identifying a bottleneck. Only then discuss company roles: executor, pure-play, beneficiary or optionality. An optional exposure is not confirmed revenue.',
    rubric: ['Nodes and edges have evidence, not invented company lists.', 'The bottleneck is compared against plausible alternative constraints.', 'A substitute or supply expansion condition can falsify it.'],
  },
  'research.thematic-report': {
    title: 'Theme exposure and scenario research', analytics: 'industry',
    obligations: ['theme-mechanism', 'real-exposure-vs-optionality', 'candidate-comparison', 'catalyst-scenarios', 'crowding-and-falsification'],
    method: 'Define the economic change underlying the theme, then test company exposure through disclosed revenue, orders or capex. Separate direct monetization, second-order benefit and speculative optionality. Compare genuine exposure with substitutes; a company name mentioning the theme is not evidence. Discuss catalyst timing and a scenario in which the theme grows but the company fails to monetize.',
    rubric: ['Theme-name coincidence is rejected as exposure.', 'Revenue exposure and speculative optionality are explicitly different.', 'The thesis can fail even if the theme itself grows.'],
  },
  'research.policy-report': {
    title: 'Policy clause comparison and operational implications', analytics: 'policy',
    obligations: ['version-and-authenticity-boundary', 'clause-change-register', 'effective-date-scope', 'operational-exposure-matrix', 'implementation-uncertainty'],
    method: 'Extract each supplied clause as metric clause:<locator>, role policy, period equal to its version. Compare exactly two versions with clause additions/removals/changes; incomplete excerpts do not prove whole-document deletions. Source authenticity is unverified regardless of labels supplied by users. Trace changed obligations to disclosed company exposure, preserving effective dates and exemptions. No legal advice.',
    rubric: ['Changed clauses cite both versions; omissions from excerpts are not definitive repeal.', 'Operational impact uses exposure evidence, not legal certainty.', 'User-supplied authoritative labels do not become authenticity proof.'],
  },
  'research.macro-report': {
    title: 'Macro vintage and conditional outlook research', analytics: 'macro',
    obligations: ['vintage-and-basis-register', 'cross-indicator-comparison', 'conditional-outlook', 'asset-transmission-hypotheses', 'coverage-and-revision-risk'],
    method: 'Keep each release/vintage distinct. For same-period vintage comparison use prior for the earlier release and actual for latest; for an explicitly supplied different observation period, use current comparisonPeriod naming that prior observation. Never guess a comparison period. Put frequency and seasonal basis in basis. Distinguish same-period revision from cross-period rate changes and inflation from price levels. Supplied scenario weights can be summed but their probabilities and completeness remain assumptions. Compare indicators without averaging incompatible units. With insufficient breadth, directional outlook is unavailable. Asset transmission is conditional analyst inference, never causal proof.',
    rubric: ['Vintage revisions are not called growth.', 'Frequency, seasonal basis, units and observation periods remain explicit.', 'Directional outlook requires more than one isolated indicator.'],
  },
  'research.industry-strategy': {
    title: 'Industry comparative research priorities', analytics: 'strategy',
    obligations: ['constraint-and-horizon', 'evidence-coverage-priorities', 'valuation-and-cycle-tradeoffs', 'scenario-dependent-priorities', 'unranked-and-human-review'],
    method: 'Count distinct supplied source documents supporting actual/exposure facts per entity as a separate coverage measure, not investment attractiveness. If the user explicitly supplies comparable demand/valuation scores, their 1-5 higher-is-better rubric, weights summing to one, and liquidity eligibility, compute conditional weighted research priorities. Show how changed user weights reverse ordering; do not infer missing scores, weights or eligibility. These ordinal scores are user assumptions, not observed returns or portfolio weights. Explain valuation/cycle tradeoffs with evidence; missing user horizon/risk constraints leave investment rankings unavailable. No allocations, trades or rebalance.',
    rubric: ['Research-priority method is explicit and not presented as target weight.', 'Sparse evidence does not support investment ranking.', 'Comparative tradeoffs explain scenario dependence and user constraints.'],
  },
} as const satisfies Record<string, ResearchMethod>;
export type ResearchSkillId = keyof typeof RESEARCH_METHODS;
export function isResearchSkillId(value: string): value is ResearchSkillId { return Object.hasOwn(RESEARCH_METHODS, value); }
