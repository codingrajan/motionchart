// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Timeline bar (S7). Renders only what src/engine/timecode.ts computes — position, labels, hold widths, ticks —
// so the playhead, the timecode and the holds resolve to the same frame by construction.
import { useRef } from "react";
import {
  FPS_SET,
  type FpsOption,
  frameAt,
  holdWidth,
  positionOf,
  rulerTicks,
  timecode,
} from "../engine/timecode";
import "./timeline.css";

export interface TimelineBarProps {
  total: number;
  frame: number;
  fps: FpsOption;
  holdIn: number; // frames
  holdOut: number;
  loop: boolean;
  playing: boolean;
  onSeek(frame: number): void;
  onFps(o: FpsOption): void;
  onHolds(holdIn: number, holdOut: number): void;
  onLoop(loop: boolean): void;
  onPlay(): void;
}

const pct = (x: number) => `${(x * 100).toFixed(4)}%`;

export function TimelineBar(p: TimelineBarProps) {
  const track = useRef<HTMLDivElement>(null);
  const ticks = rulerTicks(p.total, p.fps);
  const seekTo = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    p.onSeek(frameAt((clientX - r.left) / r.width, p.total));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const to = {
      ArrowLeft: p.frame - step,
      ArrowRight: p.frame + step,
      Home: 0,
      End: p.total - 1,
    }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      p.onSeek(Math.min(Math.max(to, 0), p.total - 1));
    } else if (e.key === " ") {
      e.preventDefault();
      p.onPlay();
    }
  };
  const pos = positionOf(p.frame, p.total);

  return (
    <fieldset className="tl">
      <legend className="tl-legend">Timeline</legend>
      <button
        type="button"
        className="tl-play"
        aria-label={p.playing ? "Pause" : "Play"}
        onClick={p.onPlay}
      >
        {p.playing ? (
          <svg width="9" height="11" viewBox="0 0 9 11" aria-hidden="true">
            <path d="M0 0h3v11H0zM6 0h3v11H6z" fill="currentColor" />
          </svg>
        ) : (
          <svg width="9" height="11" viewBox="0 0 9 11" aria-hidden="true">
            <path d="M0 0l9 5.5L0 11z" fill="currentColor" />
          </svg>
        )}
      </button>

      <div className="tl-scrub">
        <div className="tl-ruler" aria-hidden="true">
          {ticks
            .filter((t) => t.major)
            .map((t) => (
              <span key={t.frame} style={{ left: pct(t.position) }}>
                {t.label}
              </span>
            ))}
        </div>
        <div className="tl-ticks" aria-hidden="true">
          {ticks.map((t) => (
            <i key={t.frame} className={t.major ? "major" : ""} style={{ left: pct(t.position) }} />
          ))}
        </div>
        <div
          ref={track}
          className="tl-track"
          role="slider"
          tabIndex={0}
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuemax={p.total - 1}
          aria-valuenow={p.frame}
          aria-valuetext={timecode(p.frame, p.fps)}
          onKeyDown={onKey}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekTo(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) seekTo(e.clientX);
          }}
        >
          <div className="tl-fill" style={{ width: pct(pos) }} />
          <div
            className="tl-hold head"
            style={{ width: pct(holdWidth(p.holdIn, p.total)) }}
            title={`head hold · ${p.holdIn}f`}
          />
          <div
            className="tl-hold tail"
            style={{ width: pct(holdWidth(p.holdOut, p.total)) }}
            title={`tail hold · ${p.holdOut}f`}
          />
        </div>
        <div className="tl-playhead" style={{ left: pct(pos) }} data-frame={p.frame} />
      </div>

      <div className="tl-tc">
        <span data-testid="timecode">{timecode(p.frame, p.fps)}</span>{" "}
        <span className="dur">/ {timecode(p.total, p.fps)}</span>
      </div>

      <label className="tl-chip">
        FPS
        <select
          aria-label="Frame rate"
          value={p.fps.id}
          onChange={(e) => p.onFps(FPS_SET.find((o) => o.id === e.target.value)!)}
        >
          {FPS_SET.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      <span className="tl-chip">
        Hold
        <span className="tl-v">
          <label>
            in
            <input
              aria-label="Head hold, frames"
              type="number"
              min={0}
              value={p.holdIn}
              onChange={(e) => p.onHolds(Math.max(0, Number(e.target.value)), p.holdOut)}
            />
            f
          </label>
          {" · "}
          <label>
            out
            <input
              aria-label="Tail hold, frames"
              type="number"
              min={0}
              value={p.holdOut}
              onChange={(e) => p.onHolds(p.holdIn, Math.max(0, Number(e.target.value)))}
            />
            f
          </label>
        </span>
      </span>

      <button
        type="button"
        role="switch"
        aria-checked={p.loop}
        className="tl-loop"
        onClick={() => p.onLoop(!p.loop)}
      >
        <span className="tl-switch" />
        Loop
      </button>
    </fieldset>
  );
}
