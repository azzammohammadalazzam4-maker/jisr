/**
 * Simple, explainable segmentation: a sign is "active" while the hands move,
 * and is cut after a short quiet period. This is deliberately dumb — it is
 * documented as a limitation, not sold as a learned segmenter.
 */

export type SegmenterEvent =
  | { kind: "idle" }
  | { kind: "active"; energy: number }
  | { kind: "complete"; frames: number[][]; durationMs: number };

export type SegmenterOptions = {
  /** Mean hand displacement per frame above which we consider the sign active. */
  threshold?: number;
  /** How long the hands must be still before we cut a sign. */
  quietMs?: number;
  minFrames?: number;
  maxFrames?: number;
};

const HAND_FROM = 18;
const HAND_TO = 102;

export class SignSegmenter {
  private frames: number[][] = [];
  private prev: number[] | null = null;
  private active = false;
  private lastMoveAt = 0;
  private startedAt = 0;

  constructor(private options: SegmenterOptions = {}) {}

  get threshold(): number {
    return this.options.threshold ?? 0.006;
  }

  get isActive(): boolean {
    return this.active;
  }

  get buffered(): number {
    return this.frames.length;
  }

  reset(): void {
    this.frames = [];
    this.prev = null;
    this.active = false;
    this.lastMoveAt = 0;
    this.startedAt = 0;
  }

  private energy(frame: number[]): number {
    if (!this.prev) return 0;
    let sum = 0;
    for (let i = HAND_FROM; i < HAND_TO; i += 1) sum += Math.abs(frame[i] - this.prev[i]);
    return sum / (HAND_TO - HAND_FROM);
  }

  push(frame: number[], now: number): SegmenterEvent {
    const energy = this.energy(frame);
    const quietMs = this.options.quietMs ?? 320;
    const minFrames = this.options.minFrames ?? 6;
    const maxFrames = this.options.maxFrames ?? 150;

    if (!this.prev) {
      this.prev = frame;
      return { kind: "idle" };
    }

    // The previous frame joins the sign: without it the first frame of the
    // movement is lost and every word ends a little short.
    if (!this.frames.length && !this.active) this.frames.push(this.prev);
    this.prev = frame;

    const threshold = this.threshold;

    let event: SegmenterEvent = { kind: "idle" };
    if (energy > threshold) {
      if (!this.active) {
        this.active = true;
        this.startedAt = now;
      }
      this.lastMoveAt = now;
      event = { kind: "active", energy };
    }

    this.frames.push(frame);
    if (this.frames.length > maxFrames) this.frames.shift();

    if (now - this.lastMoveAt > quietMs && this.frames.length >= minFrames) {
      const frames = this.frames;
      const durationMs = Math.max(0, now - this.startedAt);
      this.frames = [];
      this.active = false;
      event = { kind: "complete", frames, durationMs };
    }

    this.prev = frame;
    return event;
  }
}
