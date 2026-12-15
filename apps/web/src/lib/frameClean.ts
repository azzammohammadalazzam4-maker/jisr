/**
 * Clean the 105-float landmark frames before the avatar shows them or the
 * matchers compare them.
 *
 * Camera frames can be messy: the body is half out of view, the hands flicker
 * on and off, or the shoulders turn so the normalisation blows up. A raw bad
 * frame makes the 3D figure jump or collapse. This module turns every frame
 * into a calm, complete frame: a standing body, and both hands always present
 * (a relaxed hand when the camera did not see one).
 *
 * Layout (same as lib/vision.ts and ai/jisr_ai/features.py):
 *   [0:18] pose 9 points, [18:60] left hand 21, [60:102] right hand 21,
 *   [102] pose present, [103] left present, [104] right present.
 */

import { FEATURE_DIM, RELAXED_HAND, handPoints, restPose, type Point } from "./letters";

const finite = (v: number): boolean => typeof v === "number" && Number.isFinite(v);

/** Clamp a number into a range. */
function clampValue(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Pull a point back to a maximum distance from an origin. */
function limit(origin: Point, point: Point, max: number): Point {
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const d = Math.hypot(dx, dy);
  if (d <= max || d < 1e-6) return { x: point.x, y: point.y };
  const k = max / d;
  return { x: origin.x + dx * k, y: origin.y + dy * k };
}

function writePoints(out: number[], offset: number, points: Point[]): void {
  points.forEach((point, i) => {
    out[offset + i * 2] = point.x;
    out[offset + i * 2 + 1] = point.y;
  });
}

/** Read one hand from a frame, or null when it is missing or broken. */
function readHand(frame: number[], offset: number, flag: number): Point[] | null {
  if (!(frame[flag] >= 0.5)) return null;
  const points: Point[] = [];
  for (let i = 0; i < 21; i += 1) {
    const x = frame[offset + i * 2];
    const y = frame[offset + i * 2 + 1];
    if (!finite(x) || !finite(y) || Math.abs(x) > 3.5 || Math.abs(y) > 3.5) return null;
    points.push({ x, y });
  }
  return points;
}

/**
 * Move a hand so its wrist sits at the arm length the elbow allows, and draw
 * either that hand (when given 21 points) or a relaxed hand at the wrist.
 */
function placeHand(
  out: number[],
  offset: number,
  points: Point[] | null,
  restAngle: number,
  shoulder: Point,
  elbow: Point,
): Point {
  if (!points) {
    const relaxed = handPoints(RELAXED_HAND.curls, 1, restAngle, elbow, 1.25);
    writePoints(out, offset, relaxed);
    return elbow;
  }
  const wrist = limit(shoulder, points[0], 1.3);
  const fixedWrist = limit(elbow, wrist, 0.78);
  if (points.length === 21) {
    const dx = fixedWrist.x - wrist.x;
    const dy = fixedWrist.y - wrist.y;
    writePoints(
      out,
      offset,
      points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
    );
    return fixedWrist;
  }
  const relaxed = handPoints(RELAXED_HAND.curls, 1, restAngle, fixedWrist, 1.25);
  writePoints(out, offset, relaxed);
  return fixedWrist;
}

/**
 * Make one frame safe to animate or compare.
 * The result always has: a standing pose (shoulders 1 unit apart, hips fixed),
 * hands attached to the wrists, and finite numbers everywhere.
 */
export function sanitizeFrame(input: number[]): number[] {
  const frame = new Array<number>(FEATURE_DIM).fill(0);
  for (let i = 0; i < FEATURE_DIM; i += 1) {
    const v = input?.[i];
    frame[i] = finite(v) ? v : 0;
  }
  const out = new Array<number>(FEATURE_DIM).fill(0);
  // Use the same standing shape the generated signs use: both arms at the
  // sides, wrists lower than the shoulders. An avatar built on a different
  // resting pose would jump between the camera and the animation.
  const rest = restPose();

  // --- body: valid only when the pose was seen and looks like a person ---
  let poseOk = frame[102] >= 0.5;
  if (poseOk) {
    for (let i = 0; i < 18; i += 1) {
      if (!finite(frame[i]) || Math.abs(frame[i]) > 5) poseOk = false;
    }
    // Shoulders sit at +-0.5 after normalisation; anything else is not usable.
    if (Math.abs(frame[2] - 0.5) > 0.3 || Math.abs(frame[4] + 0.5) > 0.3) poseOk = false;
    if (Math.abs(frame[3]) > 0.7 || Math.abs(frame[5]) > 0.7) poseOk = false;
    if (!finite(frame[0]) || !finite(frame[1])) poseOk = false;
  }

  const pose: Point[] = rest.map((p) => ({ ...p }));
  let leftElbow = pose[3];
  let rightElbow = pose[4];
  let leftShoulder = pose[1];
  let rightShoulder = pose[2];

  if (poseOk) {
    const tilt = clampValue((frame[3] - frame[5]) / 2, -0.2, 0.2);
    leftShoulder = { x: 0.5, y: tilt };
    rightShoulder = { x: -0.5, y: -tilt };
    leftElbow = limit(leftShoulder, { x: clampValue(frame[6], -2, 2), y: clampValue(frame[7], -1.6, 2) }, 0.85);
    rightElbow = limit(rightShoulder, { x: clampValue(frame[8], -2, 2), y: clampValue(frame[9], -1.6, 2) }, 0.85);
    pose[0] = { x: clampValue(frame[0], -0.5, 0.5), y: clampValue(frame[1], -0.8, -0.15) };
    pose[1] = leftShoulder;
    pose[2] = rightShoulder;
    pose[3] = leftElbow;
    pose[4] = rightElbow;
    // A standing figure: the hips never depend on what the camera saw below
    // the waist (usually nothing, which is what broke the old figure).
    pose[7] = { x: 0.3, y: 1.32 };
    pose[8] = { x: -0.3, y: 1.32 };
  }

  // --- hands: a broken or missing hand never leaves a gap or a knot ---
  const palmSize = (points: Point[] | null): boolean => {
    if (!points) return false;
    const palm = Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y);
    return palm > 0.025 && palm < 0.65;
  };
  const rawLeft = poseOk ? readHand(frame, 18, 103) : null;
  const rawRight = poseOk ? readHand(frame, 60, 104) : null;
  pose[5] = placeHand(out, 18, palmSize(rawLeft) ? rawLeft : null, 170, leftShoulder, leftElbow);
  pose[6] = placeHand(out, 60, palmSize(rawRight) ? rawRight : null, -170, rightShoulder, rightElbow);

  // --- keep the two hands clean of leftovers: no NaN, no infinity ---
  for (let i = 0; i < FEATURE_DIM; i += 1) {
    if (!Number.isFinite(out[i])) out[i] = 0;
  }

  writePoints(out, 0, pose);
  out[102] = 1;
  out[103] = 1;
  out[104] = 1;
  return out;
}

/** Clean a whole sequence (recorded motion or generated frames). */
export function sanitizeFrames(frames: number[][]): number[][] {
  return frames.map((frame) => sanitizeFrame(frame));
}
