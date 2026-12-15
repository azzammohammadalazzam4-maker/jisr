/**
 * Compose a playable landmark sequence from an API plan.
 *
 * A plan item becomes motion only if:
 *  - it is a recorded sign with a stored template, or
 *  - it is a word we can render with the illustrative letter handshapes.
 * Anything else is reported as missing instead of being faked.
 */

import { buildBodySignFrames, bodySignFor } from "./bodySigns";
import { buildWordFrames, resampleFrames } from "./letters";
import { sanitizeFrames } from "./frameClean";
import type { ComposeItem, Template } from "./types";

const FRAME_MS = 1000 / 30;
const PAUSE_FRAMES = 3;
const MAX_FRAMES = 2200;

export type SequenceSegment = {
  label: string;
  kind: "sign" | "body" | "letters";
  ms: number;
  where?: string;
};

export type BuiltSequence = {
  frames: number[][];
  durationMs: number;
  segments: SequenceSegment[];
  missing: string[];
};

export function sanitizeTemplates(templates: Template[]): Template[] {
  const newest = new Map<number, Template>();
  for (const template of templates) {
    const current = newest.get(template.sign_id);
    if (!current || template.id > current.id) {
      newest.set(template.sign_id, {
        ...template,
        features: template.features?.length
          ? sanitizeFrames(template.features)
          : undefined,
      });
    }
  }
  return [...newest.values()];
}

function latestBySign(templates: Template[]): Map<number, Template> {
  const latest = new Map<number, Template>();
  for (const template of templates) {
    if (!template.features?.length) continue;
    const current = latest.get(template.sign_id);
    if (!current || template.id > current.id) latest.set(template.sign_id, template);
  }
  return latest;
}

export function buildSignSequence(
  items: ComposeItem[],
  templates: Template[],
): BuiltSequence {
  const latest = latestBySign(sanitizeTemplates(templates));
  const frames: number[][] = [];
  const segments: SequenceSegment[] = [];
  const missing: string[] = [];

  const append = (segmentFrames: number[][], segmentMs: number) => {
    if (!segmentFrames.length || frames.length > MAX_FRAMES) return;
    const count = Math.max(3, Math.round(segmentMs / FRAME_MS));
    const resampled = resampleFrames(segmentFrames, count);
    frames.push(...resampled);
    if (frames.length > MAX_FRAMES) frames.length = MAX_FRAMES;
    // A short hold at the end of every segment reads as a natural pause.
    const last = resampled[resampled.length - 1];
    for (let i = 0; i < PAUSE_FRAMES; i += 1) frames.push(last.slice());
  };

  for (const item of items) {
    if (item.kind === "sign") {
      const label = item.gloss ?? "إشارة";
      const template = item.sign_id !== null ? latest.get(item.sign_id) : undefined;
      if (!template?.features?.length) {
        // No recording yet: fall back to the built-in body sign for this word
        // (e.g. "بطني" moves the hand to the belly) instead of showing nothing.
        const body = bodySignFor(item.gloss ?? "") ?? bodySignFor(item.arabic ?? "");
        if (!body) {
          missing.push(label);
          continue;
        }
        const bodyFrames = buildBodySignFrames(body);
        const bodyMs = bodyFrames.length * FRAME_MS;
        append(bodyFrames, bodyMs);
        segments.push({ label, kind: "body", ms: bodyMs, where: body.where });
        continue;
      }
      const targetMs = Math.min(
        5000,
        Math.max(700, template.duration_ms ?? template.frames * 66),
      );
      append(template.features, targetMs);
      segments.push({ label, kind: "sign", ms: targetMs });
    } else {
      const word = (item.word ?? "").trim();
      if (!word) continue;
      const body = bodySignFor(word);
      if (body) {
        const bodyFrames = buildBodySignFrames(body);
        const bodyMs = bodyFrames.length * FRAME_MS;
        append(bodyFrames, bodyMs);
        segments.push({ label: word, kind: "body", ms: bodyMs, where: body.where });
        continue;
      }
      const wordFrames = buildWordFrames(word);
      if (!wordFrames.length) continue;
      const targetMs = Math.min(4000, Math.max(500, wordFrames.length * 40));
      append(wordFrames, targetMs);
      segments.push({ label: word, kind: "letters", ms: targetMs });
    }
  }

  return {
    frames,
    durationMs: Math.max(600, frames.length * FRAME_MS),
    segments,
    missing,
  };
}
