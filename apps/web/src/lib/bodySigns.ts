/**
 * Body-location sign library.
 *
 * A word is shown as a real whole-body gesture: the signing hand travels to a
 * body location (belly, head, chest, mouth, ear, shoulder, wrist …) and performs
 * a short natural motion there (rub, tap, shake, wave, slide, hold).
 *
 * Example: "بطني" -> hand on the belly doing a small circle.
 *          "شعري" / "أحلق" -> hand on the head / hair.
 *
 * IMPORTANT (honesty): these placements follow common Arabic and Jordanian sign
 * practice, but this table is written by the developers, not collected from
 * native signers. Treat it as a readable approximation, not a certified lexicon.
 *
 * Output frames use the same 105-value contract as lib/letters.ts:
 *   [0:18] pose (9 points) · [18:60] left hand · [60:102] right hand · [102:105] presence.
 */

import {
  FEATURE_DIM,
  RELAXED_HAND,
  handPoints,
  neutralPose,
  type Curls,
  type Point,
} from "./letters";

export type MotionKind = "rub" | "tap" | "shake" | "wave" | "outward" | "slide" | "hold";

export type BodySign = {
  /** Surface forms that map to this gesture. */
  words: string[];
  /** Where the signing (right) hand goes, in pose space (shoulder = 0, hips = 1.32). */
  anchor: Point;
  motion: MotionKind;
  curls: Curls;
  spread?: number;
  rotate?: number;
  /** Use the left hand as well, mirrored on the other side of the body. */
  twoHands?: boolean;
  /** Short human label shown in the UI. */
  where: string;
};

export const BODY_SIGN_NOTICE =
  "حركات الجسم هنا مبنية على الاستخدام الشائع في إشارة الأردن والعربية، وكُتبت يدوياً داخل المشروع. ليست معجماً موثّقاً من مُشيرين أصليين.";

const OPEN: Curls = [0.1, 0.05, 0.05, 0.05, 0.08];
const FLAT: Curls = [0.15, 0.02, 0.02, 0.02, 0.02];
const FIST: Curls = [0.9, 1, 1, 1, 1];
const LOOSE: Curls = [0.25, 0.3, 0.3, 0.3, 0.35];
const POINT: Curls = [0.85, 0, 1, 1, 1];
const CUP: Curls = [0.35, 0.35, 0.4, 0.45, 0.5];

/** y values: nose -0.42 · shoulders 0 · chest 0.22 · belly 0.78 · hips 1.32. */
export const BODY_SIGNS: BodySign[] = [
  // ---------- البطن والوجع ----------
  {
    words: ["بطني", "بطن", "المعدة", "معدتي", "جوعان", "جوع", "جعت"],
    anchor: { x: -0.04, y: 0.74 },
    motion: "rub",
    curls: FLAT,
    spread: 4,
    where: "على البطن",
  },
  {
    words: ["يوجعني", "وجع", "ألم", "الم", "يؤلمني", "مريض", "مرض", "تعبان", "تعب"],
    anchor: { x: -0.04, y: 0.72 },
    motion: "tap",
    curls: LOOSE,
    where: "على البطن مع نقر",
  },
  {
    words: ["ظهر", "ظهري"],
    anchor: { x: -0.3, y: 0.55 },
    motion: "rub",
    curls: FLAT,
    where: "خلف الظهر",
  },
  {
    words: ["صدري", "صدر", "قلبي", "قلب"],
    anchor: { x: -0.14, y: 0.26 },
    motion: "tap",
    curls: LOOSE,
    where: "على الصدر",
  },

  // ---------- الرأس والشعر ----------
  {
    words: ["شعري", "شعر", "أحلق", "احلق", "حلاقة", "أحلق شعري"],
    anchor: { x: -0.16, y: -0.66 },
    motion: "slide",
    curls: LOOSE,
    spread: 3,
    where: "على الشعر",
  },
  {
    words: ["راسي", "رأس", "رأسي", "صداع", "يصدع"],
    anchor: { x: -0.2, y: -0.54 },
    motion: "tap",
    curls: FIST,
    where: "على الرأس",
  },
  {
    words: ["جبهتي", "جبهة"],
    anchor: { x: -0.1, y: -0.58 },
    motion: "hold",
    curls: FLAT,
    where: "على الجبهة",
  },
  {
    words: ["عيني", "عين", "أرى", "ارى", "شفت", "رأيت"],
    anchor: { x: -0.12, y: -0.44 },
    motion: "tap",
    curls: POINT,
    where: "عند العين",
  },
  {
    words: ["أذني", "اذني", "أذن", "اذن", "أسمع", "اسمع", "سمعت", "سماعة"],
    anchor: { x: -0.3, y: -0.42 },
    motion: "hold",
    curls: LOOSE,
    where: "عند الأذن",
  },
  {
    words: ["أنفي", "انفي", "أنف", "انف"],
    anchor: { x: -0.03, y: -0.44 },
    motion: "tap",
    curls: POINT,
    where: "عند الأنف",
  },
  {
    words: ["فمي", "فم", "أسناني", "اسناني", "سن", "أسنان", "اسنان"],
    anchor: { x: -0.06, y: -0.3 },
    motion: "tap",
    curls: POINT,
    where: "عند الفم",
  },
  {
    words: ["أكل", "اكل", "طعام", "آكل", "أريد آكل"],
    anchor: { x: -0.08, y: -0.3 },
    motion: "tap",
    curls: CUP,
    where: "عند الفم (إطعام)",
  },
  {
    words: ["ماء", "أشرب", "اشرب", "شرب", "عطشان", "عطش"],
    anchor: { x: -0.12, y: -0.34 },
    motion: "slide",
    curls: CUP,
    where: "كأس عند الفم",
  },
  {
    words: ["أتكلم", "اتكلم", "كلام", "حكي", "أحكي", "احكي", "تكلم"],
    anchor: { x: -0.08, y: -0.32 },
    motion: "outward",
    curls: FLAT,
    where: "من الفم إلى الأمام",
  },

  // ---------- التواصل والضمائر ----------
  {
    words: ["مرحبا", "السلام عليكم", "أهلا", "اهلا", "هلا"],
    anchor: { x: -0.36, y: -0.5 },
    motion: "wave",
    curls: OPEN,
    spread: 6,
    where: "تحية عند الرأس",
  },
  {
    words: ["شكرا", "شكراً", "أشكرك", "اشكرك"],
    anchor: { x: -0.1, y: -0.24 },
    motion: "outward",
    curls: FLAT,
    where: "من الذقن إلى الأمام",
  },
  {
    words: ["من فضلك", "لو سمحت", "فضلك", "رجاء"],
    anchor: { x: -0.1, y: 0.26 },
    motion: "rub",
    curls: FLAT,
    where: "على الصدر",
  },
  {
    words: ["آسف", "اسف", "آسفة", "اسفة"],
    anchor: { x: -0.12, y: 0.24 },
    motion: "rub",
    curls: FIST,
    where: "قبضة على الصدر",
  },
  {
    words: ["أحبك", "احبك", "حب", "أحب", "احب"],
    anchor: { x: -0.14, y: 0.24 },
    motion: "hold",
    curls: FIST,
    twoHands: true,
    where: "اليدان على الصدر",
  },
  {
    words: ["أنا", "انا", "اسمي", "أسمي"],
    anchor: { x: -0.1, y: 0.24 },
    motion: "tap",
    curls: POINT,
    where: "إشارة إلى الصدر",
  },
  {
    words: ["أنت", "انت", "أنتي", "انتي", "هم"],
    anchor: { x: -0.22, y: 0.06 },
    motion: "outward",
    curls: POINT,
    where: "إشارة إلى الأمام",
  },
  {
    words: ["نعم", "أيوه", "ايوه", "موافق"],
    anchor: { x: -0.16, y: 0.04 },
    motion: "tap",
    curls: FIST,
    where: "قبضة تتأرجح",
  },
  {
    words: ["لا", "كلا", "ممنوع"],
    anchor: { x: -0.24, y: 0.02 },
    motion: "shake",
    curls: POINT,
    where: "سبابة تتحرك يميناً ويساراً",
  },
  {
    words: ["أين", "اين", "وين"],
    anchor: { x: -0.26, y: 0.08 },
    motion: "shake",
    curls: FLAT,
    spread: 4,
    where: "كف مفتوح يتحرك",
  },
  {
    words: ["متى", "وقت", "الساعة"],
    anchor: { x: -0.16, y: -0.16 },
    motion: "tap",
    curls: FIST,
    where: "على الخد عند الوقت",
  },
  {
    words: ["كيف", "كيف حالك", "كيفك", "شلونك"],
    anchor: { x: -0.3, y: 0.06 },
    motion: "outward",
    curls: OPEN,
    spread: 5,
    where: "كفّان نحو الشخص",
    twoHands: true,
  },
  {
    words: ["مساعدة", "ساعدني", "ساعد", "أحتاج مساعدة"],
    anchor: { x: -0.2, y: 0.14 },
    motion: "outward",
    curls: FLAT,
    twoHands: true,
    where: "كفّان مرفوعان",
  },
  {
    words: ["انتظر", "استنى", "لحظة"],
    anchor: { x: -0.3, y: 0.02 },
    motion: "hold",
    curls: FLAT,
    twoHands: true,
    where: "كفّان أمام الجسم",
  },
  {
    words: ["توقف", "قف", "خلاص", "كفى"],
    anchor: { x: -0.3, y: 0.0 },
    motion: "hold",
    curls: FLAT,
    where: "كف مسطّح إلى الأمام",
  },

  // ---------- الأماكن والأشخاص ----------
  {
    words: ["طبيب", "دكتور", "الدكتور"],
    anchor: { x: 0.34, y: 0.62 },
    motion: "tap",
    curls: LOOSE,
    where: "على الرسغ (نبض)",
  },
  {
    words: ["مستشفى", "المستشفى"],
    anchor: { x: 0.4, y: 0.3 },
    motion: "tap",
    curls: POINT,
    where: "رسم صليب على الذراع",
  },
  {
    words: ["مدرسة", "المدرسة", "تعلم", "أتعلم", "دراسة"],
    anchor: { x: -0.18, y: -0.44 },
    motion: "outward",
    curls: FLAT,
    where: "من الرأس إلى الأمام",
  },
  {
    words: ["بيت", "البيت", "منزل", "دار"],
    anchor: { x: -0.2, y: -0.5 },
    motion: "hold",
    curls: FLAT,
    twoHands: true,
    where: "سقف باليدين",
  },
  {
    words: ["عمل", "شغل", "وظيفة"],
    anchor: { x: 0.36, y: 0.56 },
    motion: "tap",
    curls: FIST,
    where: "قبضة على الرسغ",
  },
  {
    words: ["عائلة", "أهل", "اهل", "عيلتي"],
    anchor: { x: -0.3, y: 0.06 },
    motion: "rub",
    curls: OPEN,
    twoHands: true,
    where: "دائرتان أمام الجسم",
  },
  {
    words: ["اليوم", "الآن", "الان"],
    anchor: { x: -0.18, y: 0.12 },
    motion: "slide",
    curls: FLAT,
    where: "كفّان تنزلان أمام الجسم",
    twoHands: true,
  },
  {
    words: ["غدا", "غداً", "بكرة", "بكره"],
    anchor: { x: -0.2, y: -0.1 },
    motion: "outward",
    curls: FLAT,
    where: "إلى الأمام مع الوجه",
  },
  {
    words: ["نوم", "أنام", "انام", "نعسان", "متعب"],
    anchor: { x: -0.14, y: -0.2 },
    motion: "slide",
    curls: FLAT,
    twoHands: true,
    where: "الخدّ على الكف",
  },
  {
    words: ["حمام", "تواليت", "دورة مياه"],
    anchor: { x: -0.16, y: 0.08 },
    motion: "shake",
    curls: FIST,
    where: "قبضة تتحرك",
  },

  // ---------- المقادير والمشاعر ----------
  {
    words: ["كبير", "كبيرة", "ضخم"],
    anchor: { x: -0.42, y: 0.06 },
    motion: "outward",
    curls: OPEN,
    spread: 8,
    twoHands: true,
    where: "اليدان تتباعدان",
  },
  {
    words: ["صغير", "صغيرة", "قليل"],
    anchor: { x: -0.16, y: 0.06 },
    motion: "slide",
    curls: OPEN,
    twoHands: true,
    where: "اليدان تتقاربان",
  },
  {
    words: ["جيد", "منيح", "تمام", "زين"],
    anchor: { x: -0.26, y: 0.0 },
    motion: "outward",
    curls: OPEN,
    spread: 5,
    where: "كف مفتوح إلى الأمام",
  },
  {
    words: ["سيء", "سيئ", "وحش"],
    anchor: { x: -0.34, y: 0.1 },
    motion: "outward",
    curls: LOOSE,
    where: "يد تنقلب للخارج",
  },
  {
    words: ["سعيد", "فرحان", "مبسوط", "فرح"],
    anchor: { x: -0.12, y: 0.2 },
    motion: "tap",
    curls: FLAT,
    twoHands: true,
    where: "أصابع على الصدر تتحرك للأعلى",
  },
  {
    words: ["حزين", "زعلان", "زعل"],
    anchor: { x: -0.1, y: -0.42 },
    motion: "slide",
    curls: OPEN,
    twoHands: true,
    where: "يدان تنزلان على الوجه",
  },
  {
    words: ["انتبه", "خطر", "احترس"],
    anchor: { x: -0.3, y: 0.02 },
    motion: "shake",
    curls: OPEN,
    where: "كفّان تهتزان",
    twoHands: true,
  },
];

const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;

export function normalizeWord(raw: string): string {
  return raw
    .replace(DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\u0621-\u064a0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const INDEX = new Map<string, BodySign>();
for (const sign of BODY_SIGNS) {
  for (const word of sign.words) INDEX.set(normalizeWord(word), sign);
}

/** Look up a gesture for one word, with and without the article. */
export function bodySignFor(raw: string): BodySign | null {
  const word = normalizeWord(raw);
  if (!word) return null;
  const direct = INDEX.get(word);
  if (direct) return direct;
  if (word.startsWith("ال")) {
    const bare = INDEX.get(word.slice(2));
    if (bare) return bare;
  }
  // Possessive / pronoun endings: بطني · شعري · رأسي · قلبه.
  for (const suffix of ["ي", "ه", "ها", "ك", "نا", "هم"]) {
    if (word.endsWith(suffix) && word.length > suffix.length + 1) {
      const stem = INDEX.get(word.slice(0, -suffix.length));
      if (stem) return stem;
    }
  }
  return null;
}

const FRAME_MS = 1000 / 30;
const REST_WRIST: Point = { x: -0.12, y: 0.3 };
const REST_LEFT: Point = { x: 0.5, y: 1.0 };

function easeInOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Motion of the hand around its anchor over the action phase (u: 0..1). */
function motionOffset(kind: MotionKind, u: number): Point {
  const tau = Math.PI * 2;
  switch (kind) {
    case "rub":
      return { x: Math.cos(u * tau * 1.4) * 0.05, y: Math.sin(u * tau * 1.4) * 0.04 };
    case "tap":
      return { x: 0, y: -Math.abs(Math.sin(u * Math.PI * 3)) * 0.07 };
    case "shake":
      return { x: Math.sin(u * Math.PI * 4) * 0.08, y: 0 };
    case "wave":
      return { x: Math.sin(u * Math.PI * 3) * 0.1, y: -Math.abs(Math.sin(u * Math.PI * 3)) * 0.03 };
    case "outward":
      return { x: -easeInOut(u) * 0.16, y: -easeInOut(u) * 0.08 };
    case "slide":
      return { x: -easeInOut(u) * 0.06, y: easeInOut(u) * 0.14 };
    case "hold":
    default:
      return { x: Math.sin(u * Math.PI * 2) * 0.008, y: 0 };
  }
}

function writePoints(out: number[], offset: number, points: Point[]): void {
  points.forEach((point, i) => {
    out[offset + i * 2] = point.x;
    out[offset + i * 2 + 1] = point.y;
  });
}

function elbowFor(wrist: Point, shoulder: Point, sign: 1 | -1): Point {
  return {
    x: shoulder.x + (wrist.x - shoulder.x) * 0.52 + sign * 0.1,
    y: shoulder.y + (wrist.y - shoulder.y) * 0.55 + 0.12,
  };
}

function makeFrame(sign: BodySign, wrist: Point, sway: number, leftAnchor: Point | null): number[] {
  const pose = neutralPose().map((point) => ({ ...point }));
  const breath = Math.sin(sway) * 0.006;

  pose[6] = { x: wrist.x, y: wrist.y + breath };
  pose[4] = elbowFor(pose[6], pose[2], -1);
  pose[0] = { x: sway * 0.01, y: pose[0].y };

  let leftWrist = REST_LEFT;
  if (leftAnchor) {
    leftWrist = { x: leftAnchor.x, y: leftAnchor.y + breath };
    pose[5] = leftWrist;
    pose[3] = elbowFor(leftWrist, pose[1], 1);
  } else {
    // The other hand stays alive: a relaxed, small lift and sway with the
    // body while the signing hand works.
    leftWrist = {
      x: 0.48 + Math.sin(sway * 0.8) * 0.035,
      y: 0.9 + Math.cos(sway * 0.6) * 0.04,
    };
    pose[5] = leftWrist;
    pose[3] = elbowFor(leftWrist, pose[1], 1);
  }

  const out = new Array<number>(FEATURE_DIM).fill(0);
  writePoints(out, 0, pose);

  const rightHand = handPoints(
    sign.curls,
    sign.spread ?? 0,
    sign.rotate ?? 0,
    { x: pose[6].x, y: pose[6].y - 0.02 },
    1.25,
  );
  const leftHand = leftAnchor
    ? handPoints(sign.curls, sign.spread ?? 0, -(sign.rotate ?? 0), { x: leftWrist.x, y: leftWrist.y - 0.02 }, 1.25)
    : handPoints(RELAXED_HAND.curls, 2, 162 + Math.sin(sway * 0.5) * 4, leftWrist, 1.3);

  writePoints(out, 18, leftHand);
  writePoints(out, 60, rightHand);
  out[102] = 1;
  out[103] = 1;
  out[104] = 1;
  return out;
}

/**
 * Frames for one body sign: reach the location, perform the motion, return.
 * The hand always travels from the rest position, so the figure looks human.
 */
export function buildBodySignFrames(sign: BodySign, reachMs = 480, actionMs = 900): number[][] {
  const reach = Math.max(4, Math.round(reachMs / FRAME_MS));
  const action = Math.max(6, Math.round(actionMs / FRAME_MS));
  const back = Math.max(4, Math.round(420 / FRAME_MS));
  const total = reach + action + back;

  const mirrored: Point | null = sign.twoHands
    ? { x: Math.abs(sign.anchor.x) + 0.06, y: sign.anchor.y }
    : null;

  const frames: number[][] = [];
  for (let i = 0; i < total; i += 1) {
    let wrist: Point;
    if (i < reach) {
      const t = easeInOut(i / Math.max(1, reach - 1));
      wrist = lerpPoint(REST_WRIST, sign.anchor, t);
    } else if (i < reach + action) {
      const u = (i - reach) / Math.max(1, action - 1);
      const offset = motionOffset(sign.motion, u);
      wrist = { x: sign.anchor.x + offset.x, y: sign.anchor.y + offset.y };
    } else {
      const t = easeInOut((i - reach - action) / Math.max(1, back - 1));
      const last = motionOffset(sign.motion, 1);
      wrist = lerpPoint({ x: sign.anchor.x + last.x, y: sign.anchor.y + last.y }, REST_WRIST, t);
    }

    let leftAnchor: Point | null = null;
    if (mirrored) {
      const progress = i < reach ? i / Math.max(1, reach - 1) : i >= reach + action ? 1 - (i - reach - action) / Math.max(1, back - 1) : 1;
      leftAnchor = lerpPoint(REST_LEFT, mirrored, Math.min(1, Math.max(0, progress)));
      // The passive hand follows the motion of the active one.
      if (i >= reach && i < reach + action) {
        const offset = motionOffset(sign.motion, (i - reach) / Math.max(1, action - 1));
        leftAnchor = { x: leftAnchor.x + offset.x * 0.5, y: leftAnchor.y + offset.y * 0.5 };
      }
    }

    frames.push(makeFrame(sign, wrist, i * 0.28, leftAnchor));
  }
  return frames;
}
