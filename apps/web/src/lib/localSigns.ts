/**
 * Signs recorded on this device only, kept in the browser.
 *
 * The public site has no server, so the API calls fall back to this store: the
 * same 105-float frames are kept in localStorage and matched with the same
 * banded DTW the backend uses. Nothing leaves the device.
 */

import type { Template } from "./types";

const KEY = "jisr.localSigns.v1";
const RESAMPLE = 32;
const BAND = 0.25;

export type LocalSign = {
  id: string;
  label: string;
  frames: number[][];
  durationMs: number;
  createdAt: string;
};

export type LocalMatch = { label: string; distance: number; confidence: number };

function read(): LocalSign[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LocalSign[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => Array.isArray(item?.frames) && item.frames.length > 1);
  } catch {
    return [];
  }
}

function write(signs: LocalSign[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(signs.slice(-60)));
  } catch {
    /* a full disk must not break the app */
  }
}

export function loadLocalSigns(): LocalSign[] {
  return read();
}

export function saveLocalSign(label: string, frames: number[][], durationMs: number): LocalSign {
  const clean = label.trim();
  const signs = read().filter((item) => item.label !== clean);
  const sign: LocalSign = {
    id: `${Date.now()}`,
    label: clean,
    frames,
    durationMs,
    createdAt: new Date().toISOString(),
  };
  write([...signs, sign]);
  return sign;
}

/** Same shape as the API templates, so the avatar can replay local signs. */
export function localTemplates(): Template[] {
  // Negative ids: they never collide with the server's sign ids.
  return read().map((sign, index) => ({
    id: -(index + 1),
    sign_id: -(index + 1),
    gloss: sign.label,
    arabic: sign.label,
    frames: sign.frames.length,
    duration_ms: sign.durationMs,
    signer: "local",
    source: "web",
    created_at: sign.createdAt,
    features: sign.frames,
  }));
}

function resample(sequence: number[][], n = RESAMPLE): number[][] {
  const rows = sequence.length;
  if (rows === n) return sequence;
  if (rows === 1) return new Array(n).fill(sequence[0]);
  const out: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    const pos = (i / (n - 1)) * (rows - 1);
    const low = Math.floor(pos);
    const high = Math.min(rows - 1, low + 1);
    const t = pos - low;
    const a = sequence[low];
    const b = sequence[high];
    const row: number[] = [];
    for (let d = 0; d < a.length; d += 1) row.push(a[d] + (b[d] - a[d]) * t);
    out.push(row);
  }
  return out;
}

/** Banded DTW with path-length normalisation; 0 is a perfect match. */
function dtw(a: number[][], b: number[][]): number {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return Infinity;
  const band = Math.max(2, Math.round(BAND * Math.max(n, m)));
  const inf = Infinity;
  let prev = new Array<number>(m + 1).fill(inf);
  prev[0] = 0;
  for (let i = 1; i <= n; i += 1) {
    const cur = new Array<number>(m + 1).fill(inf);
    const lo = Math.max(1, i - band);
    const hi = Math.min(m, i + band);
    for (let j = lo; j <= hi; j += 1) {
      let cost = 0;
      const ai = a[i - 1];
      const bj = b[j - 1];
      for (let d = 0; d < ai.length; d += 1) {
        const diff = ai[d] - bj[d];
        cost += diff * diff;
      }
      cost = Math.sqrt(cost);
      const best = Math.min(prev[j], prev[j - 1], cur[j - 1]);
      cur[j] = cost + (best === inf ? inf : best);
    }
    prev = cur;
  }
  const total = prev[m];
  if (!Number.isFinite(total)) return Infinity;
  return total / (n + m);
}

export function recognizeLocal(frames: number[][], maxDistance: number): LocalMatch | null {
  const signs = read();
  if (!signs.length || frames.length < 2) return null;
  const query = resample(frames);
  let best: LocalMatch | null = null;
  for (const sign of signs) {
    const distance = dtw(query, resample(sign.frames));
    if (!Number.isFinite(distance)) continue;
    if (!best || distance < best.distance) {
      best = {
        label: sign.label,
        distance,
        confidence: Math.max(0, Math.min(1, 1 - distance / (maxDistance || 0.3))),
      };
    }
  }
  if (!best) return null;
  return best.distance <= maxDistance ? best : null;
}
