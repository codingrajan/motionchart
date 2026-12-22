// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Shared frame math for the timeline (S7; PRD Round-2 "timeline integrity"): the playhead, the scrub fill, the
// hold zones, the ruler and every timecode label are computed here from frame numbers, so they resolve to the
// same frame by construction. Drop-frame is a labelling convention only — the frame count never changes.
export interface FpsOption {
  id: string;
  label: string;
  fps: number;
  base: number; // frames per timecode second
  dropFrame: boolean;
}

// D-025 conform set, in menu order.
export const FPS_SET: readonly FpsOption[] = [
  { id: "23.976", label: "23.976", fps: 24000 / 1001, base: 24, dropFrame: false },
  { id: "24", label: "24", fps: 24, base: 24, dropFrame: false },
  { id: "25", label: "25", fps: 25, base: 25, dropFrame: false },
  { id: "29.97df", label: "29.97 DF", fps: 30000 / 1001, base: 30, dropFrame: true },
  { id: "30", label: "30", fps: 30, base: 30, dropFrame: false },
  { id: "50", label: "50", fps: 50, base: 50, dropFrame: false },
  { id: "60", label: "60", fps: 60, base: 60, dropFrame: false },
];

const two = (n: number) => String(n).padStart(2, "0");

// SMPTE 12M drop-frame for 29.97: labels ;00 and ;01 are skipped at the start of every minute except
// every tenth — 18 labels per 17,982 frames.
function dropFrameCount(n: number): number {
  const d = Math.floor(n / 17_982);
  const m = n % 17_982;
  return n + 18 * d + (m > 1 ? 2 * Math.floor((m - 2) / 1_798) : 0);
}

export function timecode(frame: number, o: FpsOption): string {
  const n = o.dropFrame ? dropFrameCount(frame) : frame;
  const b = o.base;
  const ff = n % b;
  const ss = Math.floor(n / b) % 60;
  const mm = Math.floor(n / (b * 60)) % 60;
  const hh = Math.floor(n / (b * 3600));
  return `${two(hh)}:${two(mm)}:${two(ss)}${o.dropFrame ? ";" : ":"}${two(ff)}`;
}

// Frame n of N sits at n / (N − 1) of the track: the first frame at the left edge, the last at the right.
export function positionOf(frame: number, total: number): number {
  return total > 1 ? frame / (total - 1) : 0;
}

export function frameAt(position: number, total: number): number {
  return Math.min(Math.max(Math.round(position * (total - 1)), 0), total - 1);
}

export function holdWidth(frames: number, total: number): number {
  return total > 1 ? frames / (total - 1) : 0;
}

export interface Tick {
  frame: number;
  position: number;
  major: boolean;
  label: string;
}

const MAJOR_S = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

// The frame that carries a label count c (c = timecode seconds × base). Non-drop: c itself. Drop-frame: c minus
// the labels skipped before it; a minute-start label that was skipped maps to the first real frame (;02).
function frameOfLabel(c: number, o: FpsOption): number {
  if (!o.dropFrame) return c;
  const m = Math.floor(c / 1800);
  const inMinute = c % 1800;
  const label = m % 10 !== 0 && inMinute < 2 ? c + (2 - inMinute) : c;
  return label - 2 * (m - Math.floor(m / 10));
}

// Ticks sit on timecode seconds (what an NLE's ruler marks — at 23.976, 00:00:30:00 is frame 720, not the
// frame nearest 30 real seconds). At most five labelled majors; minors at a third (or half) of a major.
export function rulerTicks(total: number, o: FpsOption): Tick[] {
  const seconds = total / o.base;
  const major = MAJOR_S.find((s) => seconds / s <= 5) ?? 600;
  const minor = major % 3 === 0 ? major / 3 : major / 2;
  const ticks: Tick[] = [];
  for (let s = 0; ; s += minor) {
    const frame = frameOfLabel(Math.round(s * o.base), o);
    if (frame > total - 1) break;
    const isMajor = Math.abs(s / major - Math.round(s / major)) < 1e-9;
    ticks.push({
      frame,
      position: positionOf(frame, total),
      major: isMajor,
      label: isMajor ? timecode(frame, o) : "",
    });
  }
  return ticks;
}

export interface LoopRange {
  in: number;
  out: number;
}

// Playback's next frame: past the out point it wraps to the in point when looping; otherwise it stops at the end.
export function wrapLoop(frame: number, range: LoopRange, total: number, loop: boolean): number {
  if (!loop) return Math.min(frame, total - 1);
  if (frame <= range.out) return frame;
  return range.in + ((frame - range.in) % (range.out - range.in + 1));
}
