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
  const all = read();
  // Keep up to 3 samples per word: the same sign done a little differently
  // still matches one of them.
  const same = all.filter((item) => item.label === clean).slice(-2);
  const rest = all.filter((item) => item.label !== clean);
  const sign: LocalSign = {
    id: `${Date.now()}`,
    label: clean,
    frames,
    durationMs,
    createdAt: new Date().toISOString(),
  };
  write([...rest, ...same, sign]);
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

/** Drop still frames at the start and end: they only add timing noise. */
function trimStill(sequence: number[][]): number[][] {
  if (sequence.length < 5) return sequence;
  const move = (a: number[], b: number[]) => {
    let sum = 0;
    let count = 0;
    for (let i = 18; i < 102 && i < a.length; i += 1) {
      sum += Math.abs(a[i] - b[i]);
      count += 1;
    }
    return count ? sum / count : 0;
  };
  const eps = 0.002;
  let lo = 1;
  let hi = sequence.length - 2;
  while (lo < sequence.length - 2 && move(sequence[lo - 1], sequence[lo]) < eps) lo += 1;
  while (hi > lo && move(sequence[hi], sequence[hi + 1]) < eps) hi -= 1;
  const out = sequence.slice(Math.max(0, lo - 1), Math.min(sequence.length, hi + 2));
  return out.length >= 2 ? out : sequence;
}

/** Light 3-frame smoothing: camera landmarks shake a little every frame. */
function smooth(sequence: number[][]): number[][] {
  const n = sequence.length;
  if (n < 3) return sequence;
  const out: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    const a = sequence[Math.max(0, i - 1)];
    const b = sequence[i];
    const c = sequence[Math.min(n - 1, i + 1)];
    const row: number[] = new Array<number>(b.length);
    for (let d = 0; d < b.length; d += 1) row[d] = (a[d] + b[d] + c[d]) / 3;
    out.push(row);
  }
  return out;
}

function prepare(sequence: number[][]): number[][] {
  return smooth(resample(trimStill(sequence)));
}

/** Swap the left and right hand slots of every frame. */
function swapHands(sequence: number[][]): number[][] {
  return sequence.map((frame) => {
    const row = frame.slice();
    for (let i = 0; i < 42; i += 1) {
      const left = 18 + i;
      const right = 60 + i;
      row[left] = frame[right];
      row[right] = frame[left];
    }
    row[103] = frame[104];
    row[104] = frame[103];
    return row;
  });
}

export function recognizeLocal(frames: number[][], maxDistance: number): LocalMatch | null {
  const signs = read();
  if (!signs.length || frames.length < 2) return null;
  const query = prepare(frames);
  // The camera can name a hand Left on one frame and Right on the next: try
  // the swapped slots too and take the closer one.
  const swapped = prepare(swapHands(frames));
  // Best distance for each word (a word may have several saved samples).
  const bestByLabel = new Map<string, number>();
  for (const sign of signs) {
    const template = prepare(sign.frames);
    const distance = Math.min(dtw(query, template), dtw(swapped, template));
    if (!Number.isFinite(distance)) continue;
    const prev = bestByLabel.get(sign.label);
    if (prev === undefined || distance < prev) bestByLabel.set(sign.label, distance);
  }
  let best: LocalMatch | null = null;
  for (const [label, distance] of bestByLabel) {
    if (!best || distance < best.distance) {
      best = {
        label,
        distance,
        confidence: Math.max(0, Math.min(1, 1 - distance / (maxDistance || 0.65))),
      };
    }
  }
  if (!best) return null;
  // The on-device matcher must accept a clear repeat of the same motion.
  return best.distance <= Math.max(maxDistance, 0.65) ? best : null;
}
