/** Shared types mirroring the backend schemas. */

export type Sign = {
  id: number;
  gloss: string;
  arabic: string;
  region: string;
  notes: string | null;
  validated: boolean;
  created_at: string;
  templates: number;
};

export type Template = {
  id: number;
  sign_id: number;
  gloss: string;
  arabic: string;
  frames: number;
  duration_ms: number | null;
  signer: string | null;
  source: string;
  created_at: string;
  features?: number[][] | null;
};

export type Match = {
  sign_id: number;
  gloss: string;
  arabic: string;
  distance: number;
  confidence: number;
  template_id: number | null;
};

export type RecognizeResponse = {
  matches: Match[];
  unknown: boolean;
  reason: string;
  latency_ms: number;
  n_templates: number;
  feature_dim: number;
};

export type Health = {
  status: string;
  version: string;
  feature_dim: number;
  templates: number;
  signs: number;
  mode: string;
};

export type Stats = {
  signs: number;
  signs_with_templates: number;
  templates: number;
  database: string;
  database_bytes: number;
  feature_dim: number;
};

export type EvaluationReport = {
  ok: boolean;
  reason?: string;
  protocol?: string;
  n_templates?: number;
  n_signs?: number;
  accuracy?: number;
  correct?: number;
  evaluated?: number;
  mean_confidence?: number;
  per_sign?: Record<string, { evaluated: number; correct: number; accuracy: number }>;
  confusion?: Record<string, Record<string, number>>;
  max_distance?: number;
  elapsed_ms?: number;
  caveats?: string[];
};

export type Message = {
  id: string;
  who: "deaf" | "hearing" | "system";
  text: string;
  at: number;
  meta?: string;
};

export type ComposeItem = {
  kind: "sign" | "letters";
  sign_id: number | null;
  gloss: string | null;
  arabic: string | null;
  word: string | null;
  has_motion: boolean;
  frames: number;
  duration_ms: number | null;
};

export type ComposeResponse = {
  text: string;
  mode: "fingerspell" | "strict" | string;
  items: ComposeItem[];
  tokens: number;
  matched_tokens: number;
  unknown_tokens: string[];
  coverage: number;
  warnings: string[];
  source: string;
  latency_ms: number;
};

export type ShareInfo = {
  url: string;
  local_url: string;
  lan_url: string | null;
  lan_enabled: boolean;
};

export type AIStatus = {
  configured: boolean;
  base_url: string | null;
  model: string | null;
  key_present: boolean;
  note: string;
};
