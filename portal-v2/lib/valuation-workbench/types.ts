export type ValuationProfile = "cxmt-double-band" | "generic-dcf" | "nike-china-sotp";

export type ValuationInputs = Record<string, number | string>;

export interface ValuationResult {
  profile: ValuationProfile;
  method: string;
  currency: "CNY" | "USD";
  unit: string;
  outputs: Record<string, number>;
  cashflow: Array<Record<string, number | string>>;
  checks: Record<string, boolean>;
  warnings: string[];
}

export interface ValuationField {
  key: string;
  label: string;
  type: "number" | "percent";
  unit?: string;
  help?: string;
  min?: number;
  max?: number;
  step?: number;
}

export interface ValuationProfileConfig {
  id: ValuationProfile;
  label: string;
  eyebrow: string;
  description: string;
  method: string;
  currency: "CNY" | "USD";
  fields: ValuationField[];
  defaults: ValuationInputs;
}
