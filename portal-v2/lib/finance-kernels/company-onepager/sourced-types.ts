export interface SourcedObservation {
  value: number | string;
  unit: string;
  period: string;
  /** Accounting or measurement basis, for example reported-quarter. */
  basis: string;
  as_of: string;
  source_document_ids: string[];
}

export interface SourcedNote {
  text: string;
  source_document_ids: string[];
}
