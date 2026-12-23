// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Export modal, pre-S17 (packet S8 ruling 6): the three formats at 1080p through the S6 engine, feature-detected, with
// honest refusals, progress, cancel and "don't close this tab". S17 replaces it with 02-export.html's final modal.
import { useEffect, useRef, useState } from "react";
import { type FrameSpec, drawAt, specDuration } from "../engine/frameLoop";
import { frameCount } from "../engine/frames";
import {
  ExportCancelled,
  type Quality,
  avcCodecString,
  bitrateFor,
  buildEncoderConfig,
  exportMp4,
  exportWebm,
} from "../export/encoder";
import { estimate, inMemoryCeiling, pngRenderer, writePngSequence } from "../export/pngseq";

type Format = "webm" | "mp4" | "png";
type Phase =
  | { kind: "choose" }
  | { kind: "rendering"; done: number; total: number }
  | { kind: "done"; filename: string; bytes: number }
  | { kind: "failed"; message: string };

const MB = 1024 * 1024;

function download(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000); // long after the browser has taken the file
}

const safeName = (s: string) =>
  s.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "motionchart";

export function ExportModal(props: { spec: FrameSpec; name: string; onClose(): void }) {
  const { spec } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const ctrl = useRef<AbortController | null>(null);
  const transparent = spec.ground === "transparent";
  const [quality, setQuality] = useState<Quality>("standard");
  const [support, setSupport] = useState<{ webm: boolean; mp4: boolean } | null>(null);
  // MP4 first where the browser can encode it: it is the one social sites accept
  const [picked, setFormat] = useState<Format | null>(null);
  const format: Format =
    picked ??
    (transparent || (support && !support.mp4 && !support.webm)
      ? "png"
      : support?.mp4
        ? "mp4"
        : "webm");
  const [pngEst, setPngEst] = useState<{ perFrame: number; total: number } | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const total = frameCount(specDuration(spec), spec.fps);
  const ceiling = inMemoryCeiling((navigator as { deviceMemory?: number }).deviceMemory);

  useEffect(() => {
    ref.current?.showModal();
    if (typeof VideoEncoder === "undefined") {
      setSupport({ webm: false, mp4: false });
      return;
    }
    const size = { width: spec.width, height: spec.height, fps: spec.fps, bitrate: 1_000_000 };
    Promise.all([
      VideoEncoder.isConfigSupported(buildEncoderConfig({ ...size, alpha: false })),
      VideoEncoder.isConfigSupported({
        ...size,
        codec: avcCodecString(spec.width, spec.height, spec.fps),
        framerate: spec.fps,
      }),
    ]).then(
      ([w, m]) => setSupport({ webm: !!w.supported, mp4: !!m.supported }),
      () => setSupport({ webm: false, mp4: false }),
    );
  }, [spec]);

  useEffect(() => {
    if (format !== "png" || pngEst || typeof OffscreenCanvas === "undefined") return;
    estimate({ frames: total, name: "f", startNumber: 1, render: pngRenderer(spec, drawAt) }).then(
      setPngEst,
      () => {},
    );
  }, [format, pngEst, spec, total]);

  const reasons: Record<Format, string | null> = {
    webm: transparent
      ? "Video renders over a solid ground — the PNG sequence carries alpha."
      : support && !support.webm
        ? "This browser can't make WebM. Chrome or Edge on a computer can."
        : null,
    mp4: transparent
      ? "Video renders over a solid ground — the PNG sequence carries alpha."
      : support && !support.mp4
        ? "This browser can't make MP4. Chrome or Edge on a computer can."
        : null,
    png:
      typeof OffscreenCanvas === "undefined"
        ? "This browser can't export. Chrome or Edge on a computer can."
        : null,
  };

  async function start() {
    const c = new AbortController();
    ctrl.current = c;
    setPhase({ kind: "rendering", done: 0, total });
    const onProgress = (done: number) => setPhase({ kind: "rendering", done, total });
    const base = safeName(props.name);
    try {
      if (format === "png") {
        const r = await writePngSequence(
          {
            frames: total,
            name: base,
            startNumber: 1,
            ceiling,
            render: pngRenderer(spec, drawAt),
            signal: c.signal,
            onProgress,
          },
          { kind: "memory" },
        );
        download(r.blob!, `${base}.zip`);
        setPhase({ kind: "done", filename: `${base}.zip`, bytes: r.bytes });
      } else {
        const run = format === "webm" ? exportWebm : exportMp4;
        const r = await run({
          ...spec,
          bitrate: bitrateFor(quality, spec.width, spec.height, spec.fps),
          keyframeEvery: Math.round(spec.fps * 2),
          signal: c.signal,
          onProgress,
        });
        const filename = `${base}.${format}`;
        download(
          new Blob([r.buffer], { type: format === "webm" ? "video/webm" : "video/mp4" }),
          filename,
        );
        setPhase({ kind: "done", filename, bytes: r.buffer.byteLength });
      }
    } catch (e) {
      if (e instanceof ExportCancelled) setPhase({ kind: "choose" });
      else setPhase({ kind: "failed", message: (e as Error).message });
    } finally {
      ctrl.current = null;
    }
  }

  const close = () => {
    ctrl.current?.abort();
    ref.current?.close();
    props.onClose();
  };

  const card = (f: Format, name: string, desc: string) => (
    <label className={`fmt-card${reasons[f] ? " disabled" : ""}`} key={f}>
      <input
        type="radio"
        name="format"
        value={f}
        checked={format === f}
        disabled={!!reasons[f]}
        onChange={() => setFormat(f)}
      />
      <span>
        <span className="name">{name}</span>
        <br />
        <span className="desc">{desc}</span>
        {reasons[f] && (
          <>
            <br />
            <span className="why">{reasons[f]}</span>
          </>
        )}
      </span>
    </label>
  );

  return (
    <dialog ref={ref} className="modal" aria-labelledby="export-h" onCancel={close}>
      <div className="modal-body">
        <h2 id="export-h">Export</h2>
        {phase.kind === "choose" && (
          <>
            <div role="radiogroup" aria-label="Format" style={{ display: "grid", gap: 8 }}>
              {card(
                "mp4",
                "MP4 · H.264",
                "for X, Instagram, YouTube and most editors · opaque, BT.709 limited range",
              )}
              {card("webm", "WebM · VP9", "opaque, sRGB / BT.709 full range")}
              {card("png", "PNG sequence (ZIP)", "straight alpha — the transparent deliverable")}
            </div>
            {format !== "png" ? (
              <label className="note">
                Quality{" "}
                <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>
                  <option value="draft">Draft</option>
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                </select>{" "}
                · ceiling ≈{" "}
                {Math.round(
                  (bitrateFor(quality, spec.width, spec.height, spec.fps) * specDuration(spec)) /
                    8 /
                    MB,
                )}{" "}
                MB
              </label>
            ) : (
              <p className="note" data-testid="png-estimate">
                {pngEst
                  ? `${total.toLocaleString("en-US")} frames × ~${Math.round(pngEst.perFrame / 1024)} KB ≈ ${Math.round(pngEst.total / MB).toLocaleString("en-US")} MB — held in memory, ceiling ${Math.round(ceiling / MB).toLocaleString("en-US")} MB`
                  : "sampling frame sizes…"}
              </p>
            )}
            <p className="note">
              {spec.width} × {spec.height} · {total.toLocaleString("en-US")} frames · exports with
              the corner watermark
            </p>
            <div className="modal-foot">
              <button type="button" className="ghost-btn" onClick={close}>
                Close
              </button>
              <button
                type="button"
                className="btn-export"
                style={{ margin: 0 }}
                disabled={!!reasons[format] || (!support && !transparent)}
                onClick={start}
              >
                Render
              </button>
            </div>
          </>
        )}
        {phase.kind === "rendering" && (
          <>
            <p className="warn">
              Don't close this tab — the encoder runs in this tab and dies with it.
            </p>
            <progress
              className="progress"
              aria-label="Export progress"
              max={phase.total}
              value={phase.done}
            />
            <p className="note mono">
              frame {phase.done.toLocaleString("en-US")} / {phase.total.toLocaleString("en-US")}
            </p>
            <div className="modal-foot">
              <button type="button" className="ghost-btn" onClick={() => ctrl.current?.abort()}>
                Cancel
              </button>
            </div>
          </>
        )}
        {phase.kind === "done" && (
          <>
            <output>
              Saved <span className="mono">{phase.filename}</span> · {(phase.bytes / MB).toFixed(1)}{" "}
              MB
            </output>
            <p className="note">Test it over footage in your editor before it goes to air.</p>
            <div className="modal-foot">
              <button type="button" className="ghost-btn" onClick={close}>
                Close
              </button>
            </div>
          </>
        )}
        {phase.kind === "failed" && (
          <>
            <p role="alert" className="warn">
              Export failed: {phase.message}. Your project is untouched.
            </p>
            <div className="modal-foot">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setPhase({ kind: "choose" })}
              >
                Back
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
