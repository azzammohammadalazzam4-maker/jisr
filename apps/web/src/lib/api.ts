import type {
  AIStatus,
  ComposeResponse,
  EvaluationReport,
  Health,
  RecognizeResponse,
  Sign,
  ShareInfo,
  Stats,
  Template,
} from "./types";

/** Empty when the API is served from the same origin (local app).
 * On GitHub Pages set VITE_API_BASE to the backend URL at build time. */
export const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");

/**
 * The static site on GitHub Pages has no server. Skip every server call there
 * so the browser console stays free of failed requests; the callers already
 * fall back to the on-device path.
 */
const HOST = typeof window !== "undefined" ? window.location.hostname : "";
export const NO_SERVER = !API_BASE && /(^|\.)github\.io$/i.test(HOST);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (NO_SERVER) throw new Error("static site: no server");
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* keep default detail */
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  health: () => request<Health>("/api/health"),
  stats: () => request<Stats>("/api/system/stats"),
  modelCard: () => request<unknown>("/api/system/model-card"),

  signs: () => request<Sign[]>("/api/signs"),
  createSign: (payload: { gloss: string; arabic?: string; notes?: string }) =>
    request<Sign>("/api/signs", { method: "POST", body: JSON.stringify(payload) }),
  deleteSign: (id: number) => request<void>(`/api/signs/${id}`, { method: "DELETE" }),

  templates: (signId: number, withFeatures = false) =>
    request<Template[]>(`/api/signs/${signId}/templates?include_features=${withFeatures ? "true" : "false"}`),
  allTemplates: (withFeatures = true) =>
    request<Template[]>(`/api/templates?include_features=${withFeatures ? "true" : "false"}`),
  addTemplate: (
    signId: number,
    payload: { features: number[][]; duration_ms?: number; signer?: string },
  ) => request<Template>(`/api/signs/${signId}/templates`, { method: "POST", body: JSON.stringify(payload) }),
  deleteTemplate: (id: number) => request<void>(`/api/templates/${id}`, { method: "DELETE" }),

  recognize: (features: number[][], maxDistance: number, topK = 3) =>
    request<RecognizeResponse>("/api/recognize", {
      method: "POST",
      body: JSON.stringify({ features, max_distance: maxDistance, top_k: topK }),
    }),

  evaluate: (maxDistance: number) =>
    request<EvaluationReport>("/api/evaluate/leave-one-out", {
      method: "POST",
      body: JSON.stringify({ max_distance: maxDistance }),
    }),
  calibrate: () =>
    request<{ ok: boolean; best?: { max_distance: number; accuracy: number }; grid?: unknown[] }>(
      "/api/evaluate/calibrate",
      { method: "POST", body: JSON.stringify({}) },
    ),

  compose: (text: string, mode: "fingerspell" | "strict", useAI = false) =>
    request<ComposeResponse>("/api/compose", {
      method: "POST",
      body: JSON.stringify({ text, mode, use_ai: useAI }),
    }),
  aiStatus: () => request<AIStatus>("/api/system/ai"),
  share: () => request<ShareInfo>("/api/system/share"),
  newRoom: () => request<{ room: string }>("/api/rooms/new", { method: "POST" }),
};
