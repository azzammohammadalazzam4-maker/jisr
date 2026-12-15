/**
 * Illustrative Arabic fingerspelling + neutral body pose.
 *
 * IMPORTANT (honesty): the letter -> handshape table below is a *visual
 * convention* made for this prototype. It is NOT a verified Jordanian or Arabic
 * sign-language alphabet, and no native signer has validated it. The UI must
 * always show that caveat. It exists so un-recorded words can still be shown
 * as something readable instead of invented motion.
 *
 * The output of this module is the same 105-float frame contract used by
 * ai/jisr_ai/features.py and lib/vision.ts:
 *   [0:18] pose (9 points), [18:60] left hand (21), [60:102] right hand (21),
 *   [102] pose present, [103] left hand present, [104] right hand present.
 */

export const FEATURE_DIM = 105;

export type Point = { x: number; y: number };

/** Curl per finger: thumb, index, middle, ring, pinky. 0 = open, 1 = closed. */
export type Curls = readonly [number, number, number, number, number];

export type HandShape = {
  curls: Curls;
  spread?: number;
  rotate?: number;
};

export const LETTER_NOTICE =
  "التهجئة هنا اصطلاح بصري توضيحي، وليست أبجدية إشارة أردنية موثّقة أو مُتحقَّقة من مُشيرين أصليين.";

const CANONICAL: Record<string, string> = {
  "أ": "ا",
  "إ": "ا",
  "آ": "ا",
  "ٱ": "ا",
  "ى": "ي",
  "ة": "ه",
  "ؤ": "و",
  "ئ": "ي",
};

export function canonicalLetter(ch: string): string {
  return CANONICAL[ch] ?? ch;
}

function isArabicLetter(ch: string): boolean {
  return /[\u0621-\u064a]/.test(ch);
}

/**
 * Handshapes for the 28 Arabic letters. Distinct enough to read as different
 * signs; not a linguistic standard. See LETTER_NOTICE.
 */
export const LETTER_SHAPES: Record<string, HandShape> = {
  "ا": { curls: [0.9, 1, 1, 1, 1], rotate: 0 },
  "ب": { curls: [0, 0, 0, 0, 0], spread: 3, rotate: 8 },
  "ت": { curls: [0.5, 1, 1, 1, 1], rotate: 4 },
  "ث": { curls: [0.8, 0, 0, 0, 0.9], spread: 10, rotate: 0 },
  "ج": { curls: [0.3, 0.45, 0.45, 0.45, 0.5], rotate: 18 },
  "ح": { curls: [0.2, 0.15, 0.15, 0.15, 0.2], spread: 4, rotate: 22 },
  "خ": { curls: [0.2, 0.15, 0.15, 0.15, 0.2], spread: 4, rotate: 38 },
  "د": { curls: [0.9, 0, 1, 1, 1], rotate: 0 },
  "ذ": { curls: [0.3, 0, 1, 1, 1], rotate: -8 },
  "ر": { curls: [0.9, 0.55, 1, 1, 1], rotate: -6 },
  "ز": { curls: [0.9, 0, 1, 1, 1], rotate: -16 },
  "س": { curls: [0.55, 1, 1, 1, 1], rotate: 10 },
  "ش": { curls: [0.85, 0, 0, 0, 0.2], spread: 14, rotate: 0 },
  "ص": { curls: [0.6, 1, 1, 1, 1], rotate: 0 },
  "ض": { curls: [0.5, 1, 1, 1, 1], rotate: 12 },
  "ط": { curls: [0, 0, 1, 1, 1], rotate: 0 },
  "ظ": { curls: [0, 0, 0, 1, 1], spread: 6, rotate: 0 },
  "ع": { curls: [0.3, 0.5, 0.5, 0.5, 0.6], rotate: 26 },
  "غ": { curls: [0.3, 0.55, 0.55, 0.55, 0.65], rotate: 34 },
  "ف": { curls: [0.2, 0.85, 0, 0, 0], rotate: 0 },
  "ق": { curls: [0.15, 0.9, 0.9, 0, 0], rotate: 0 },
  "ك": { curls: [0, 0, 0, 1, 1], spread: 8, rotate: 0 },
  "ل": { curls: [0, 0, 1, 1, 1], rotate: 0 },
  "م": { curls: [0.85, 1, 1, 1, 1], rotate: 0 },
  "ن": { curls: [0.6, 0, 0, 1, 1], spread: 5, rotate: 0 },
  "ه": { curls: [0, 0.1, 0.1, 0.1, 0.1], spread: 2, rotate: 0 },
  "و": { curls: [0.3, 0, 0, 0.6, 0], spread: 4, rotate: -10 },
  "ي": { curls: [0.8, 1, 1, 1, 0], rotate: 0 },
};

export const RELAXED_HAND: HandShape = { curls: [0.18, 0.24, 0.24, 0.24, 0.3], spread: 0.5 };

/** Neutral standing pose, in shoulder-width units, y grows downward. */
export function neutralPose(): Point[] {
  return [
    { x: 0, y: -0.42 }, // nose
    { x: 0.5, y: 0 }, // left shoulder
    { x: -0.5, y: 0 }, // right shoulder
    { x: 0.62, y: 0.5 }, // left elbow
    { x: -0.62, y: 0.5 }, // right elbow
    { x: 0.6, y: 1.0 }, // left wrist (resting)
    { x: -0.6, y: 1.0 }, // right wrist (resting)
    { x: 0.3, y: 1.32 }, // left hip
    { x: -0.3, y: 1.32 }, // right hip
  ];
}

const FINGER_BASE: Point[] = [
  { x: 0.075, y: -0.095 },
  { x: 0.026, y: -0.105 },
  { x: -0.026, y: -0.098 },
  { x: -0.078, y: -0.082 },
];

const FINGER_SEGMENTS: readonly (readonly [number, number, number])[] = [
  [0.055, 0.045, 0.032],
  [0.06, 0.048, 0.034],
  [0.055, 0.045, 0.032],
  [0.042, 0.036, 0.028],
];

const FINGER_SPREAD = [-6, -2, 2, 6];
const CURL_ANGLES = [10, 70, 150];
const DEG = Math.PI / 180;

function rotate(p: Point, degrees: number): Point {
  const r = degrees * DEG;
  return {
    x: p.x * Math.cos(r) - p.y * Math.sin(r),
    y: p.x * Math.sin(r) + p.y * Math.cos(r),
  };
}

/** Build the 21 MediaPipe-ordered hand landmarks for one handshape. */
export function handPoints(
  curls: Curls,
  spread = 0,
  rotateDeg = 0,
  wrist: Point = { x: 0, y: 0 },
  scale = 1.4,
): Point[] {
  const local: Point[] = [];
  local[0] = { x: 0, y: 0 };

  // Thumb: 1 CMC, 2 MCP, 3 IP, 4 TIP.
  let thumb: Point = { x: 0.03, y: 0.01 };
  local[1] = thumb;
  const thumbLengths = [0.06, 0.05, 0.04];
  for (let i = 0; i < 3; i += 1) {
    const angle = (55 + curls[0] * 45 + i * curls[0] * 18) * DEG;
    thumb = {
      x: thumb.x + Math.sin(angle) * thumbLengths[i],
      y: thumb.y - Math.cos(angle) * thumbLengths[i],
    };
    local[2 + i] = thumb;
  }

  // Four fingers: 5..8, 9..12, 13..16, 17..20.
  for (let f = 0; f < 4; f += 1) {
    const start = 5 + f * 4;
    let p = { ...FINGER_BASE[f] };
    local[start] = p;
    const fingerSpread = FINGER_SPREAD[f] + spread * (f - 1.5) * 0.8;
    for (let s = 0; s < 3; s += 1) {
      const angle = (fingerSpread + curls[1 + f] * CURL_ANGLES[s]) * DEG;
      p = {
        x: p.x + Math.sin(angle) * FINGER_SEGMENTS[f][s],
        y: p.y - Math.cos(angle) * FINGER_SEGMENTS[f][s],
      };
      local[start + 1 + s] = p;
    }
  }

  return local.map((point) => {
    const r = rotate(point, rotateDeg);
    return { x: wrist.x + r.x * scale, y: wrist.y + r.y * scale };
  });
}

function blendCurves(a: Curls, b: Curls, t: number): Curls {
  const lerp = (x: number, y: number) => x + (y - x) * t;
  return [
    lerp(a[0], b[0]),
    lerp(a[1], b[1]),
    lerp(a[2], b[2]),
    lerp(a[3], b[3]),
    lerp(a[4], b[4]),
  ];
}

function writePoints(out: number[], offset: number, points: Point[]): void {
  points.forEach((point, i) => {
    out[offset + i * 2] = point.x;
    out[offset + i * 2 + 1] = point.y;
  });
}

export type FrameOptions = {
  /** Phase used for the tiny idle sway (radians). */
  phase?: number;
  /** Raise the signing hand toward the head (0..1) for letters signed high. */
  raise?: number;
};

/** One complete 105-value frame for a letter handshape. */
export function makeFrame(shape: HandShape, options: FrameOptions = {}): number[] {
  const phase = options.phase ?? 0;
  const raise = options.raise ?? 0;
  const pose = neutralPose();

  const sway = Math.sin(phase) * 0.008;
  pose[0] = { x: pose[0].x + sway * 0.5, y: pose[0].y + Math.cos(phase) * 0.004 };
  pose[6] = {
    x: pose[6].x + sway + raise * 0.02,
    y: pose[6].y - raise * 0.12 + Math.cos(phase) * 0.006,
  };
  pose[4] = { x: pose[4].x + sway * 0.3, y: pose[4].y - raise * 0.04 };

  const right = handPoints(
    shape.curls,
    shape.spread ?? 0,
    shape.rotate ?? 0,
    pose[6],
    1.4,
  );

  // The supporting (left) hand moves with the signing hand, the way a person
  // gestures with both hands while explaining.
  const lift = 0.62 + raise * 0.2 + Math.sin(phase * 0.7) * 0.04;
  const leftWrist = {
    x: pose[5].x - lift * 0.42 + Math.sin(phase * 0.9) * 0.025,
    y: pose[5].y - lift + Math.cos(phase * 0.8) * 0.03,
  };
  pose[5] = leftWrist;
  pose[3] = {
    x: pose[1].x + (leftWrist.x - pose[1].x) * 0.5 + 0.08,
    y: pose[1].y + (leftWrist.y - pose[1].y) * 0.55 + 0.12,
  };
  const leftCurls = blendCurves(shape.curls, RELAXED_HAND.curls, 0.45);
  const left = handPoints(leftCurls, 3, -(shape.rotate ?? 0) - 24, leftWrist, 1.25);

  const out = new Array<number>(FEATURE_DIM).fill(0);
  writePoints(out, 0, pose);
  writePoints(out, 18, left);
  writePoints(out, 60, right);
  out[102] = 1;
  out[103] = 1;
  out[104] = 1;
  return out;
}

/** Neutral idle frame (also used by the avatar when nothing is playing). */
export function neutralFrame(): number[] {
  return makeFrame(RELAXED_HAND, { phase: 0 });
}

/**
 * Calm standing frame: both hands down, breathing and swaying a little.
 * The avatar uses it when it is not signing, so the figure looks alive.
 */
export function restPose(): Point[] {
  // Same stance as neutralPose(): arms at the sides, hips fixed, so a
  // recorded or generated sign can start from the idle frame.
  return [
    { x: 0, y: -0.42 }, // nose
    { x: 0.5, y: 0 }, // left shoulder
    { x: -0.5, y: 0 }, // right shoulder
    { x: 0.62, y: 0.52 }, // left elbow
    { x: -0.62, y: 0.52 }, // right elbow
    { x: 0.6, y: 1.0 }, // left wrist
    { x: -0.6, y: 1.0 }, // right wrist
    { x: 0.3, y: 1.32 }, // left hip
    { x: -0.3, y: 1.32 }, // right hip
  ];
}

export function idleFrame(time = 0): number[] {
  const pose = neutralPose();
  const breath = Math.sin(time * 1.5) * 0.006;
  const sway = Math.sin(time * 0.7) * 0.01;
  pose[0] = { x: sway * 0.6, y: pose[0].y + breath * 0.4 };
  pose[1] = { x: pose[1].x + breath, y: pose[1].y + sway * 0.2 };
  pose[2] = { x: pose[2].x - breath, y: pose[2].y - sway * 0.2 };
  pose[3] = { x: 0.62 + sway * 0.5, y: 0.52 + breath };
  pose[4] = { x: -0.62 + sway * 0.5, y: 0.52 - breath };
  pose[5] = { x: 0.58 + sway, y: 1.0 + breath };
  pose[6] = { x: -0.58 + sway, y: 1.0 + breath };
  const left = handPoints(RELAXED_HAND.curls, 1, 170 + Math.sin(time * 0.9) * 3, pose[5], 1.25);
  const right = handPoints(RELAXED_HAND.curls, 1, -170 - Math.sin(time * 0.9) * 3, pose[6], 1.25);
  const out = new Array<number>(FEATURE_DIM).fill(0);
  writePoints(out, 0, pose);
  writePoints(out, 18, left);
  writePoints(out, 60, right);
  out[102] = 1;
  out[103] = 1;
  out[104] = 1;
  return out;
}

/**
 * Animated frames for one Arabic word, spelled letter by letter.
 * Returns [] when the word has no Arabic letters.
 */
export function buildWordFrames(word: string, holdFrames = 8): number[][] {
  const letters = Array.from(word)
    .map(canonicalLetter)
    .filter((ch) => isArabicLetter(ch));

  if (letters.length === 0) return [];

  const frames: number[][] = [];
  let phase = 0;

  const pushHold = (shape: HandShape, hold: number, raise: number) => {
    for (let i = 0; i < hold; i += 1) {
      frames.push(makeFrame(shape, { phase, raise }));
      phase += 0.55;
    }
  };

  const first = LETTER_SHAPES[letters[0]] ?? RELAXED_HAND;
  // Entrance: relax -> first handshape.
  pushHold({ curls: blendCurves(RELAXED_HAND.curls, first.curls, 0.5) }, 3, 0);

  letters.forEach((letter, index) => {
    const shape = LETTER_SHAPES[letter] ?? RELAXED_HAND;
    const next = LETTER_SHAPES[letters[index + 1]] ?? RELAXED_HAND;
    const raise = letter === "ا" || letter === "ل" || letter === "ي" ? 0.15 : 0;
    pushHold(shape, holdFrames, raise);

    if (index < letters.length - 1) {
      for (const t of [0.5, 1]) {
        frames.push(
          makeFrame(
            {
              curls: blendCurves(shape.curls, next.curls, t),
              spread: (shape.spread ?? 0) + ((next.spread ?? 0) - (shape.spread ?? 0)) * t,
              rotate: (shape.rotate ?? 0) + ((next.rotate ?? 0) - (shape.rotate ?? 0)) * t,
            },
            { phase, raise },
          ),
        );
        phase += 0.55;
      }
    }
  });

  return frames;
}

/** Linear per-dimension resampling used to fit recorded motion to a timeline. */
export function resampleFrames(frames: number[][], count: number): number[][] {
  const n = Math.max(2, Math.round(count));
  if (frames.length === 0) return [];
  if (frames.length === 1) {
    return Array.from({ length: n }, () => frames[0].slice());
  }
  const out: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    const pos = (i / (n - 1)) * (frames.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(frames.length - 1, lo + 1);
    const t = pos - lo;
    const a = frames[lo];
    const b = frames[hi];
    const row = new Array<number>(FEATURE_DIM);
    for (let d = 0; d < FEATURE_DIM; d += 1) row[d] = a[d] + (b[d] - a[d]) * t;
    out.push(row);
  }
  return out;
}
