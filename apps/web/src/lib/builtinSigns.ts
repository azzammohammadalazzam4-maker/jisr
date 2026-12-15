/**
 * Built-in signs the camera understands without any recording.
 *
 * The app already carries a table of common Arabic body-location signs (see
 * lib/bodySigns.ts) that the avatar can show. This module makes the camera
 * understand those same motions: each built-in sign becomes a short template,
 * and the camera motion is compared with it using only what is stable across
 * people: where the wrist is relative to the shoulders, and how bent each
 * finger is (measured from joint lengths, so hand size does not matter).
 *
 * Honesty: this is an approximation built by the developers, not a certified
 * Jordanian sign-language lexicon. A sign recorded by the user always wins.
 */

import { BODY_SIGNS, buildBodySignFrames, type BodySign } from "./bodySigns";
import { sanitizeFrames } from "./frameClean";

export type BuiltinMatch = { label: string; distance: number; confidence: number };

const DIM = 12;
/** Position dims 0..3 (wrists), finger-curl dims 4..11. */
const WEIGHT = [1, 1, 1, 1, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75];
const POINTS = 24;
const DEFAULT_MAX_DISTANCE = 0.42;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Friendlier word to show than the first lookup key of a body sign. */
const DISPLAY: Record<string, string> = {
  "بطني": "بطن",
  "يوجعني": "ألم",
  "صدري": "صدر",
  "شعري": "شعر",
  "راسي": "رأس",
  "جبهتي": "جبهة",
  "عيني": "عين",
  "أذني": "أذن",
  "أنفي": "أنف",
  "فمي": "فم",
};

export function builtinLabel(sign: BodySign): string {
  const first = sign.words[0];
  return DISPLAY[first] ?? first;
}

/** All words the camera knows out of the box. */
export const BUILTIN_WORDS: string[] = BODY_SIGNS.map(builtinLabel);

/** Finger curl 0 (straight) .. 1 (folded), from joint chain lengths. */
function handCurls(frame: number[], offset: number): number[] {
  const curls: number[] = [];
  for (let f = 0; f < 4; f += 1) {
    const base = offset + (5 + f * 4) * 2;
    const x = (k: number) => frame[base + k * 2];
    const y = (k: number) => frame[base + k * 2 + 1];
    const seg = (a: number, b: number) => Math.hypot(x(a) - x(b), y(a) - y(b));
    const chain = seg(0, 1) + seg(1, 2) + seg(2, 3);
    const chord = seg(0, 3);
    const straight = chain > 1e-6 ? chord / chain : 1;
    curls.push(clamp((0.95 - straight) / 0.42, 0, 1));
  }
  return curls;
}

/**
 * Describe one frame with 12 numbers: where each wrist is relative to the
 * shoulders, and how bent each finger is.
 *
 * This is deliberately small and stable across people. The old full-frame DTW
 * compared 105 floats per frame and rejected a clear, correct motion.
 */
function descriptor(frame: number[]): number[] {
  const d = new Array<number>(DIM).fill(0);
  // Right wrist and left wrist relative to the shoulders (pose points 5, 6).
  d[0] = frame[10];
  d[1] = frame[11];
  d[2] = frame[12];
  d[3] = frame[13];
  const right = handCurls(frame, 60);
  const left = handCurls(frame, 18);
  for (let i = 0; i < 4; i += 1) {
    d[4 + i] = right[i];
    d[8 + i] = left[i];
  }
  return d;
}

function resample(sequence: number[][], n: number): number[][] {
  if (sequence.length === n) return sequence;
  if (sequence.length === 1) return new Array(n).fill(sequence[0]);
  const out: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    const pos = (i / (n - 1)) * (sequence.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(sequence.length - 1, lo + 1);
    const t = pos - lo;
    const a = sequence[lo];
    const b = sequence[hi];
    const row = new Array<number>(DIM);
    for (let k = 0; k < DIM; k += 1) row[k] = a[k] + (b[k] - a[k]) * t;
    out.push(row);
  }
  return out;
}

function dtw(a: number[][], b: number[][]): number {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return Infinity;
  const band = Math.max(2, Math.round(0.35 * Math.max(n, m)));
  let prev = new Array<number>(m + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= n; i += 1) {
    const cur = new Array<number>(m + 1).fill(Infinity);
    const lo = Math.max(1, i - band);
    const hi = Math.min(m, i + band);
    for (let j = lo; j <= hi; j += 1) {
      let cost = 0;
      for (let k = 0; k < DIM; k += 1) {
        const diff = (a[i - 1][k] - b[j - 1][k]) * WEIGHT[k];
        cost += diff * diff;
      }
      cost = Math.sqrt(cost);
      const best = Math.min(prev[j], prev[j - 1], cur[j - 1]);
      cur[j] = best === Infinity ? Infinity : cost + best;
    }
    prev = cur;
  }
  const total = prev[m];
  return Number.isFinite(total) ? total / (n + m) : Infinity;
}

type BuiltinTemplate = { label: string; frames: number[][] };
let cache: BuiltinTemplate[] | null = null;

function templates(): BuiltinTemplate[] {
  if (cache) return cache;
  cache = BODY_SIGNS.map((sign) => {
    const clean = sanitizeFrames(buildBodySignFrames(sign));
    return { label: builtinLabel(sign), frames: resample(clean.map(descriptor), POINTS) };
  });
  return cache;
}

/** Match one finished motion against the built-in signs. */
export function recognizeBuiltin(
  frames: number[][],
  maxDistance = DEFAULT_MAX_DISTANCE,
): BuiltinMatch | null {
  if (frames.length < 4) return null;
  const clean = sanitizeFrames(frames);
  if (clean.length < 4) return null;
  const query = resample(clean.map(descriptor), POINTS);

  let best: BuiltinMatch | null = null;
  for (const template of templates()) {
    const distance = dtw(query, template.frames);
    if (!Number.isFinite(distance)) continue;
    if (!best || distance < best.distance) best = { label: template.label, distance, confidence: 0 };
  }
  const limit = Math.max(0.1, maxDistance);
  if (!best || best.distance > limit) return null;
  return { ...best, confidence: Math.max(0, Math.min(1, 1 - best.distance / limit)) };
}
