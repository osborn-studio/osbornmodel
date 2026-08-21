export type FieldType = "number" | "percent" | "currency" | "date" | "integer" | "select";

export interface SelectOption {
  value: string;
  label: string;
}

export interface InputField {
  key: string;
  label: string;
  type: FieldType;
  unit?: string;
  default: number | string;
  min?: number;
  max?: number;
  step?: number;
  group: string;
  help?: string;
  options?: SelectOption[];
  /** 仅当 dependsOn 字段等于 dependsValue 时在表单中显示 */
  dependsOn?: string;
  dependsValue?: string;
}

export interface OutputSpec {
  key: string;
  label: string;
  format: "pct" | "x" | "currency" | "number";
  emphasis?: boolean;
}

export type Inputs = Record<string, number | string>;

export interface CashflowRow {
  date: string;
  label?: string;
  [series: string]: number | string | undefined;
}

export interface SensitivityGrid {
  title: string;
  rowLabel: string;
  colLabel: string;
  rows: number[];
  cols: number[];
  values: number[][];
  metric: "irr" | "moic";
  rowFormat?: "pct" | "currency" | "number";
  colFormat?: "pct" | "currency" | "number";
}

export interface WaterfallTier {
  tier: string;
  hurdle: number;
  promote: number;
  toInvestor: number;
  toDeveloper: number;
}

export interface ComputeResult {
  outputs: Record<string, number>;
  cashflow: CashflowRow[];
  /** 现金流序列中用于绘图/表格展示的数值列定义 */
  cashflowSeries: { key: string; label: string }[];
  sensitivity: SensitivityGrid[];
  waterfall: WaterfallTier[];
  warnings?: string[];
}

export interface ModelDefinition {
  id: string;
  name: string;
  currency: string;
  description: string;
  inputs: InputField[];
  outputs: OutputSpec[];
  compute: (inputs: Inputs) => ComputeResult;
  /**
   * 版本元数据（附加，单一来源 = releases.json，由 registry 注入；definition 文件不变）。
   * 未在清单登记的模型这些字段为 undefined。
   */
  version?: string;
  inputSchemaVersion?: string;
  outputSchemaVersion?: string;
}

export type ModelMeta = Omit<ModelDefinition, "compute">;
