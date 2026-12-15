/**
 * On-device landmark extraction with MediaPipe Tasks (WASM, served from our own
 * origin). Nothing here uploads frames: the video element never leaves the page.
 *
 * Feature layout (must match ai/jisr_ai/features.py):
 *   [0:18]  pose 9 points, [18:60] left hand 21, [60:102] right hand 21,
 *   [102] pose present, [103] left present, [104] right present.
 */

import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";

export const FEATURE_DIM = 105;
const POSE_IDX = [0, 11, 12, 13, 14, 15, 16, 23, 24];

export type Point = { x: number; y: number; z: number };
export type HandResult = { label: "Left" | "Right"; points: Point[] };

export type FaceRead = {
  present: boolean;
  expression: string;
  head: string;
  smile: number;
};

export type Frame = {
  features: number[];
  hands: HandResult[];
  pose: Point[] | null;
  face: FaceRead | null;
  ts: number;
};

let handLandmarker: HandLandmarker | null = null;
let poseLandmarker: PoseLandmarker | null = null;
let faceLandmarker: FaceLandmarker | null = null;
let lastHandTs = 0;
let lastPoseTs = 0;
let lastFaceTs = 0;
let lastFace: FaceRead | null = null;
let lastPose: Point[] | null = null;
// Light smoothing of the hand points: stops single-frame jumps from shaking
// both the overlay and the recogniser, without noticeable lag.
const handSmooth: { Left: Point[] | null; Right: Point[] | null } = { Left: null, Right: null };
let loading: Promise<void> | null = null;

async function withFallback<T>(make: (delegate: "GPU" | "CPU") => Promise<T>): Promise<T> {
  try {
    return await make("GPU");
  } catch (error) {
    console.warn("[jisr] GPU delegate unavailable, using CPU", error);
    return await make("CPU");
  }
}

// Works both at the root and under a sub-path (GitHub Pages).
const BASE = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
const WASM_DIR = `${BASE}/mediapipe/wasm`;
const MODEL = (name: string) => `${BASE}/models/${name}`;

/** True once at least the hand model is up; the others are extra detail. */
export function isVisionReady(): boolean {
  return handLandmarker !== null;
}

export function loadVision(): Promise<void> {
  if (loading) return loading;

  // Each model loads on its own: one failure must not take the camera down
  // and must not block the hand tracking that the recogniser needs.
  loading = (async () => {
    const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
    await Promise.all([
      withFallback((delegate) =>
        HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: MODEL("hand_landmarker.task"),
            delegate,
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.3,
          minHandPresenceConfidence: 0.3,
          minTrackingConfidence: 0.35,
        }),
      )
        .then((model) => {
          handLandmarker = model;
        })
        .catch((error) => console.warn("[jisr] hand model failed", error)),
      withFallback((delegate) =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: MODEL("pose_landmarker_lite.task"),
            delegate,
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.4,
          minPosePresenceConfidence: 0.4,
          minTrackingConfidence: 0.4,
        }),
      )
        .then((model) => {
          poseLandmarker = model;
        })
        .catch((error) => console.warn("[jisr] pose model failed", error)),
      withFallback((delegate) =>
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: MODEL("face_landmarker.task"),
            delegate,
          },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
          minFaceDetectionConfidence: 0.4,
          minFacePresenceConfidence: 0.4,
          minTrackingConfidence: 0.4,
        }),
      )
        .then((model) => {
          faceLandmarker = model;
        })
        .catch((error) => console.warn("[jisr] face model failed", error)),
    ]);
  })().catch((error) => {
    loading = null;
    throw error;
  });

  return loading;
}

/**
 * MediaPipe infers handedness assuming a mirrored (selfie) input. We display a
 * mirrored preview but feed the raw frame, so the label is flipped here to keep
 * the left/right slots consistent with what the user sees.
 */
function swapLabel(label: string): "Left" | "Right" {
  return label === "Left" ? "Right" : "Left";
}

export function buildFeatures(pose: Point[] | null, hands: HandResult[]): number[] {
  const out = new Array<number>(FEATURE_DIM).fill(0);

  let cx = 0.5;
  let cy = 0.5;
  let scale = 0.25;
  const norm = (v: number): number => (v < -4 ? -4 : v > 4 ? 4 : v);

  if (pose && pose.length > 24) {
    const ls = pose[11];
    const rs = pose[12];
    if (ls && rs) {
      cx = (ls.x + rs.x) / 2;
      cy = (ls.y + rs.y) / 2;
      // A person turned sideways has a tiny shoulder span in the image. Clamp
      // the scale so the normalised numbers can never explode.
      scale = Math.min(0.6, Math.max(0.12, Math.hypot(ls.x - rs.x, ls.y - rs.y) || 0.25));
      out[102] = 1;
      POSE_IDX.forEach((idx, k) => {
        const p = pose[idx];
        if (!p) return;
        out[k * 2] = norm((p.x - cx) / scale);
        out[k * 2 + 1] = norm((p.y - cy) / scale);
      });
    }
  }

  for (const hand of hands) {
    const offset = hand.label === "Left" ? 18 : 60;
    hand.points.forEach((p, i) => {
      const idx = offset + i * 2;
      out[idx] = norm((p.x - cx) / scale);
      out[idx + 1] = norm((p.y - cy) / scale);
    });
    out[hand.label === "Left" ? 103 : 104] = 1;
  }

  return out;
}

const FACE = { eyeL: 33, eyeR: 263, nose: 1, chin: 152 };

function blend(shapes: { categoryName: string; score: number }[], name: string): number {
  return shapes.find((shape) => shape.categoryName === name)?.score ?? 0;
}

/** Expression and head direction from one face result. Honest labels, no guessing. */
function readFace(landmarks: Point[] | null, shapes: { categoryName: string; score: number }[]): FaceRead {
  if (!landmarks || landmarks.length < 200) {
    return { present: false, expression: "لا وجه أمام الكاميرا", head: "—", smile: 0 };
  }

  const smile = (blend(shapes, "mouthSmileLeft") + blend(shapes, "mouthSmileRight")) / 2;
  const frown = (blend(shapes, "mouthFrownLeft") + blend(shapes, "mouthFrownRight")) / 2;
  const browDown = (blend(shapes, "browDownLeft") + blend(shapes, "browDownRight")) / 2;
  const browUp = blend(shapes, "browInnerUp");
  const jawOpen = blend(shapes, "jawOpen");

  let expression = "محايد";
  if (smile > 0.35) expression = "يبتسم";
  else if (browDown > 0.45 && frown > 0.2) expression = "غاضب أو متضايق";
  else if (browUp > 0.4 && frown > 0.15) expression = "حزين";
  else if (jawOpen > 0.35) expression = "يتكلم";
  else if (browUp > 0.4) expression = "متفاجئ";

  const left = landmarks[FACE.eyeL];
  const right = landmarks[FACE.eyeR];
  const nose = landmarks[FACE.nose];
  const chin = landmarks[FACE.chin];
  let head = "ينظر إليك";
  if (left && right && nose && chin) {
    const eyeMidX = (left.x + right.x) / 2;
    const eyeMidY = (left.y + right.y) / 2;
    const eyeSpan = Math.abs(left.x - right.x) || 0.1;
    const yaw = (nose.x - eyeMidX) / eyeSpan;
    const pitch = (nose.y - eyeMidY) / (Math.abs(chin.y - eyeMidY) || 0.1);
    if (yaw > 0.22) head = "ينظر جانباً";
    else if (yaw < -0.22) head = "ينظر جانباً";
    else if (pitch < 0.25) head = "رأسه مرفوع";
    else if (pitch > 0.62) head = "رأسه منخفض";
  }

  return { present: true, expression, head, smile };
}

export function detect(video: HTMLVideoElement, ts: number): Frame | null {
  if (!handLandmarker) return null;
  if (video.readyState < 2 || video.videoWidth === 0) return null;

  // Every model gets a stamp that only grows: a stamp that goes back breaks
  // the landmark graph until the page reloads.
  //
  // The hand model runs on every frame so the skeleton sticks to the moving
  // hand. The heavier body and face models run less often and reuse their
  // last result, which keeps the preview smooth on phones too.
  const handTs = Math.max(ts, lastHandTs + 1);
  lastHandTs = handTs;
  const handResult = handLandmarker.detectForVideo(video, handTs);
  const hands: HandResult[] = (handResult.landmarks ?? []).map((points, i) => {
    const label = swapLabel(handResult.handedness?.[i]?.[0]?.categoryName ?? "Right");
    const raw = points.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 }));
    const prev = handSmooth[label];
    let pts = raw;
    if (prev && prev.length === raw.length) {
      pts = raw.map((p, k) => ({
        x: prev[k].x + (p.x - prev[k].x) * 0.55,
        y: prev[k].y + (p.y - prev[k].y) * 0.55,
        z: prev[k].z + (p.z - prev[k].z) * 0.55,
      }));
    }
    handSmooth[label] = pts;
    return { label, points: pts };
  });
  // A hand that the camera did not see is cleared: the next frame starts a
  // fresh smoothing, so it cannot freeze on the old position.
  handSmooth.Left = hands.some((hand) => hand.label === "Left") ? handSmooth.Left : null;
  handSmooth.Right = hands.some((hand) => hand.label === "Right") ? handSmooth.Right : null;

  // The body model runs less often. Keep the last good body pose when it
  // blinks: dropping it would normalise the hands in another space.
  if (poseLandmarker && ts - lastPoseTs > 110) {
    const poseTs = Math.max(ts, lastPoseTs + 1);
    lastPoseTs = poseTs;
    try {
      const poseResult = poseLandmarker.detectForVideo(video, poseTs);
      const found = (poseResult.landmarks?.[0] ?? null) as Point[] | null;
      if (found && found.length > 24) {
        lastPose = found.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 }));
      }
    } catch (error) {
      console.warn("[jisr] pose read failed", error);
    }
  }
  const pose: Point[] | null = lastPose;

  // The face model is the heaviest one: run it a few times a second only.
  // A failure here must never stop the capture loop.
  if (faceLandmarker && ts - lastFaceTs > 380) {
    const faceTs = Math.max(ts, lastFaceTs + 1);
    lastFaceTs = faceTs;
    try {
      const faceResult = faceLandmarker.detectForVideo(video, faceTs);
      const points = (faceResult.faceLandmarks?.[0] ?? null) as Point[] | null;
      const shapes = faceResult.faceBlendshapes?.[0]?.categories ?? [];
      lastFace = readFace(points, shapes);
    } catch (error) {
      console.warn("[jisr] face read failed", error);
      lastFace = { present: false, expression: "تعذّرت قراءة الوجه", head: "—", smile: 0 };
    }
    (window as unknown as { __jisrFace?: FaceRead | null }).__jisrFace = lastFace;
  }

  return {
    features: buildFeatures(pose, hands),
    hands,
    pose: pose ? pose.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })) : null,
    face: lastFace,
    ts,
  };
}

const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const POSE_BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
];

/** Draw landmarks on a canvas whose intrinsic size matches the video. */
export function drawOverlay(canvas: HTMLCanvasElement, frame: Frame | null): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!frame) return;

  const W = canvas.width;
  const H = canvas.height;

  if (frame.pose) {
    ctx.strokeStyle = "rgba(94, 234, 212, 0.55)";
    ctx.lineWidth = 2;
    for (const [a, b] of POSE_BONES) {
      const pa = frame.pose[a];
      const pb = frame.pose[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo(pa.x * W, pa.y * H);
      ctx.lineTo(pb.x * W, pb.y * H);
      ctx.stroke();
    }
  }

  for (const hand of frame.hands) {
    ctx.strokeStyle = hand.label === "Left" ? "rgba(250, 204, 21, 0.9)" : "rgba(56, 189, 248, 0.9)";
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 2;
    for (const [a, b] of HAND_BONES) {
      const pa = hand.points[a];
      const pb = hand.points[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo(pa.x * W, pa.y * H);
      ctx.lineTo(pb.x * W, pb.y * H);
      ctx.stroke();
    }
    for (const p of hand.points) {
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
