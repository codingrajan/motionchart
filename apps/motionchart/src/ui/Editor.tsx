// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Editor shell v1 (S8; 02-ux §2 zones, mockup 01-editor.html). One Project value is the whole editable state: the
// panels edit it, the stage and every export derive from it (project/derive.ts), autosave writes it, .mchart saves it.
import { useEffect, useMemo, useRef, useState } from "react";
import type { BarRaceData } from "../data/barRace";
import { parseCsv } from "../data/csv";
import type { Mapped } from "../data/mapping";
import { parseInWorker } from "../data/parseClient";
import { fetchSheet, sheetsCsvUrl } from "../data/sheets";
import { fontGate } from "../engine/fonts";
import { type FrameSpec, drawAt, specDuration } from "../engine/frameLoop";
import { frameCount } from "../engine/frames";
import { LINE_RAMPS, buildLineReveal } from "../engine/lineReveal";
import { colorFor } from "../engine/palette";
import { FPS_SET, wrapLoop } from "../engine/timecode";
import { buildTimeline } from "../engine/timeline";
import {
  type SaveState,
  autosaveNote,
  browserStorage,
  clearAutosave,
  readAutosave,
  writeAutosave,
} from "../project/autosave";
import {
  LINE_TAIL_MIN,
  MOTION,
  archetypeNeeds,
  chartData,
  frameInputs,
  lineCfg,
  timelineCfg,
} from "../project/derive";
import {
  SAMPLE_BUTTONS,
  initialProject,
  isSampleName,
  isUntouchedSample,
  sampleProject,
} from "../project/samples";
import {
  ARCHETYPE_ASPECTS,
  ASPECT_SIZE,
  type Archetype,
  type AspectPreset,
  type MotionPreset,
  type Project,
  parseProject,
  serializeProject,
} from "../project/schema";
import { BrandMark } from "./BrandMark";
import { ExportModal } from "./ExportModal";
import { AUTHOR, REPO } from "./PhoneView";
import { TimelineBar } from "./TimelineBar";
import "./editor.css";

const CHECKER =
  "repeating-conic-gradient(#9E9E9E 0% 25%, #787878 0% 50%) 0 0 / calc(100% * 32 / 1920 * 2) auto";
const DESK = "#131316";

type Parse =
  | { status: "parsing" }
  | { status: "ok"; m: Mapped }
  | { status: "error"; message: string };

function download(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000); // long after the browser has taken the file
}

const BAR_GLYPH = (
  <svg width="52" height="24" viewBox="0 0 52 24" fill="none" aria-hidden="true">
    <rect x="0" y="1" width="44" height="3.5" fill="#F2F2F0" />
    <rect x="0" y="7.5" width="34" height="3.5" fill="#C2C5CD" />
    <rect x="0" y="14" width="24" height="3.5" fill="#9C9EA6" />
    <rect x="0" y="20.5" width="14" height="3.5" fill="#74767E" />
  </svg>
);
const LINE_GLYPH = (
  <svg width="52" height="24" viewBox="0 0 52 24" fill="none" aria-hidden="true">
    <path
      d="M2 20 C12 18 16 9 26 11 S40 6 46 4"
      stroke="#F2F2F0"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M2 14 C12 16 18 20 28 17 S40 15 46 12"
      stroke="#9C9EA6"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <circle cx="46" cy="4" r="2.5" fill="#F2F2F0" />
    <circle cx="46" cy="12" r="2.5" fill="#9C9EA6" />
  </svg>
);

// Switching archetype (S11): line reveal is 16:9 only for now, and each archetype has its own default holds — a project
// still on the other archetype's defaults takes this one's (bar race 1.5 / 1.5 s; line reveal 1.0 / 2.5 s, MC-D-019).
const HOLD_DEFAULTS: Record<Archetype, [number, number]> = {
  "bar-race": [1.5, 1.5],
  "line-reveal": [1.0, 2.5],
};
function switchArchetype(p: Project, to: Archetype): void {
  if (p.archetype === to) return;
  const [i0, o0] = HOLD_DEFAULTS[p.archetype];
  if (p.timeline.holdIn === i0 && p.timeline.holdOut === o0) {
    [p.timeline.holdIn, p.timeline.holdOut] = HOLD_DEFAULTS[to];
  }
  if (to === "line-reveal") p.timeline.holdOut = Math.max(p.timeline.holdOut, LINE_TAIL_MIN);
  if (!ARCHETYPE_ASPECTS[to].includes(p.layout.aspect)) p.layout.aspect = ARCHETYPE_ASPECTS[to][0]!;
  p.archetype = to;
}

const CHECK = (
  <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true">
    <path
      d="M1 4l2.6 2.6L9 1.2"
      stroke="currentColor"
      strokeWidth="1.4"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export function Editor() {
  const storage = useMemo(browserStorage, []);
  const first = useMemo(() => initialProject(readAutosave(storage), location.search), [storage]);
  const [project, setProject] = useState<Project>(first.project);
  const update = (f: (p: Project) => void) =>
    setProject((p) => {
      const n = structuredClone(p);
      f(n);
      return n;
    });
  const [save, setSave] = useState<SaveState>(null);
  const [notice, setNotice] = useState<string | null>(
    first.keptOwnWork ? "Opened your saved project, not the sample in the link." : null,
  );
  const [parse, setParse] = useState<Parse>({ status: "parsing" });
  const [data, setData] = useState<BarRaceData | null>(null); // last good mapping: a bad paste never blanks the stage
  const [fonts, setFonts] = useState<"loading" | "ready" | string>("loading");
  const [frame, setFrame] = useState(0);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  // a sample plays by itself, so the first thing on screen is a moving chart; a visitor's own project never does
  const [playing, setPlaying] = useState(
    () =>
      isUntouchedSample(first.project) &&
      first.project.name !== "untitled-race" &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [exporting, setExporting] = useState(false);
  const [still, setStill] = useState<string | null>(null);
  const [sheetUrl, setSheetUrl] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    fontGate().then(
      () => setFonts("ready"),
      (e: unknown) => setFonts(String(e)),
    );
  }, []);

  // data: the CSV text is the source of truth; the worker maps it
  const csv = project.data.csv;
  useEffect(() => {
    let live = true;
    setParse({ status: "parsing" });
    parseInWorker(csv).then((r) => {
      if (!live) return;
      if (r.ok) {
        setParse({ status: "ok", m: r });
        setData(r.data);
      } else setParse({ status: "error", message: r.message });
    });
    return () => {
      live = false;
    };
  }, [csv]);

  // autosave, debounced
  useEffect(() => {
    const t = setTimeout(
      () =>
        // an unedited sample is not the visitor's work: keep nothing, so a later visit gets the current sample
        setSave(
          isUntouchedSample(project)
            ? clearAutosave(storage)
            : writeAutosave(storage, project, new Date()),
        ),
      600,
    );
    return () => clearTimeout(t);
  }, [project, storage]);

  const fps = FPS_SET.find((o) => o.id === project.timeline.fps)!;
  const [W, H] = ASPECT_SIZE[project.layout.aspect];
  const [guides, setGuides] = useState(true); // preview aid, not project state
  const inputs = frameInputs(project);
  const variant = inputs.variant!;
  // Rebuilt on any project edit: a 10-series, 20-period solve is cheap next to a draw.
  const tl = useMemo(
    () => (data ? buildTimeline(chartData(data, project, variant), timelineCfg(project)) : null),
    [data, project, variant],
  );
  // the full set's colours, for the series list (removed series keep theirs)
  const fullColors = useMemo(
    () =>
      data ? buildTimeline(data, timelineCfg(project)).slots.map((s) => colorFor(s, variant)) : [],
    [data, project, variant],
  );
  // S11: a line reveal of the same (removal-pinned) data, coloured through the bar race's name → slot map
  const needs = data ? archetypeNeeds(data) : null;
  const line = useMemo(
    () =>
      data && tl && project.archetype === "line-reveal" && !archetypeNeeds(data)["line-reveal"]
        ? buildLineReveal(chartData(data, project, variant), lineCfg(project), tl.slots)
        : null,
    [data, tl, project, variant],
  );
  const title = project.text.title || data?.title || "Untitled chart";
  const spec: FrameSpec | null = tl
    ? {
        ...inputs,
        text: { ...inputs.text, title },
        timeline: tl,
        line: line ?? undefined,
        fps: fps.fps,
        width: W,
        height: H,
      }
    : null;
  const total = spec ? frameCount(specDuration(spec), fps.fps) : 1;
  const shown = Math.min(frame, total - 1);

  useEffect(() => {
    // the golden harness's preview path: software raster, like every export path (S9)
    const ctx = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (ctx && spec && fonts === "ready") drawAt(ctx, spec, shown);
  });

  // preview playback: the frame whose time has elapsed (the export never samples playback — D-018)
  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    const from = frameRef.current;
    let raf = 0;
    const tick = (now: number) => {
      const next = wrapLoop(
        from + Math.floor(((now - start) / 1000) * fps.fps),
        { in: 0, out: total - 1 },
        total,
        project.timeline.loop,
      );
      setFrame(next);
      if (!project.timeline.loop && next >= total - 1) setPlaying(false);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, fps, total, project.timeline.loop]);

  function loadText(text: string, kind: "paste" | "file" | "sheets", name: string) {
    if (!text.trim()) return;
    update((p) => {
      if (isSampleName(p.name))
        p.name = (kind === "file" && name.replace(/\.[^.]*$/, "").slice(0, 120)) || "my-chart";
      p.data = { source: { kind, name }, csv: text };
      p.removed = [];
      p.text = { title: "", subtitle: "", source: "" };
    });
    setFrame(0);
  }

  const okToReplace = () =>
    isUntouchedSample(project) ||
    confirm("Replace your current chart? Save it first if you want to keep it.");

  async function openProject(file: File) {
    const r = parseProject(await file.text());
    if (r.ok) {
      setProject(r.project);
      setFrame(0);
      setNotice(null);
    } else setNotice(r.message);
  }

  const mode = project.canvas.mode;
  const backdrop =
    mode === "transparent"
      ? still
        ? `center / cover no-repeat url(${still})`
        : project.canvas.checker
          ? CHECKER
          : DESK
      : DESK;
  const backdropKind =
    mode === "transparent"
      ? still
        ? "still"
        : project.canvas.checker
          ? "checker"
          : "plain"
      : "plain";

  const m = parse.status === "ok" ? parse.m : null;
  const preview = useMemo(() => parseCsv(csv.split(/\r?\n/).slice(0, 9).join("\n")).rows, [csv]);
  const header = preview[0] ?? [];
  const numericCols = new Set(
    m ? (m.roles.shape === "long" ? [m.roles.value] : m.roles.values) : [],
  );

  return (
    <div
      className="app"
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={async (e) => {
        const f = e.dataTransfer.files[0];
        if (!f) return;
        e.preventDefault(); // or the browser leaves the page to show the file
        if (!/\.(csv|tsv|txt|mchart)$/i.test(f.name)) {
          setNotice("Drop a CSV, TSV or .mchart file.");
          return;
        }
        if (!okToReplace()) return;
        setNotice(null);
        if (/\.mchart$/i.test(f.name)) openProject(f);
        else loadText(await f.text(), "file", f.name);
      }}
    >
      {/* ================= TOP BAR (Z6) ================= */}
      <header className="topbar">
        <BrandMark />
        <input
          className="project-name"
          aria-label="Project name"
          value={project.name}
          onChange={(e) =>
            update((p) => {
              p.name = e.target.value.slice(0, 120);
            })
          }
        />
        <label className="ghost-btn">
          Open…
          <input
            type="file"
            accept=".mchart,application/json"
            className="vh"
            aria-label="Open project file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openProject(f);
              e.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          className="ghost-btn"
          onClick={() =>
            download(
              new Blob([serializeProject(project)], { type: "application/json" }),
              `${project.name.replace(/[^\w.-]+/g, "-") || "project"}.mchart`,
            )
          }
        >
          Save .mchart
        </button>
        {notice && (
          <span className="topbar-error" role="alert">
            {notice}
          </span>
        )}
        <div className="topbar-spacer" />
        <div className={`autosave-note${save && !save.ok ? " bad" : ""}`} data-testid="autosave">
          <span className="dot" aria-hidden="true" />
          {autosaveNote(save)}
        </div>
        <a className="ghost-btn" href={REPO} target="_blank" rel="noreferrer">
          Code on GitHub
        </a>
      </header>

      <div className="main">
        {/* ================= DATA (Z1) ================= */}
        <section className="panel left" aria-label="Data">
          <div className="section">
            <h2 className="panel-label">Data</h2>
            <div className="source-row">
              <div className="source-icon" aria-hidden="true">
                {project.data.source.kind === "sheets" ? "URL" : "CSV"}
              </div>
              <div className="source-meta">
                <div className="source-name" data-testid="source-name">
                  {project.data.source.name}
                </div>
                <div className="source-sub" data-testid="source-sub">
                  {parse.status === "parsing"
                    ? "parsing…"
                    : m
                      ? m.rowsUsed < m.rowsTotal
                        ? `${m.rowsTotal} rows · ${m.rowsTotal - m.rowsUsed} skipped`
                        : `${m.rowsTotal} rows · parsed clean`
                      : "not charted"}
                </div>
              </div>
            </div>
            <fieldset className="sample-row" aria-label="Samples">
              {SAMPLE_BUTTONS.map(([id, label]) => (
                <button
                  type="button"
                  className="ghost-btn"
                  key={id}
                  onClick={() => {
                    if (!okToReplace()) return;
                    setProject(sampleProject(id));
                    setFrame(0);
                    setNotice(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </fieldset>
            <textarea
              className="paste-area"
              aria-label="Paste your CSV"
              placeholder="Paste your CSV here, or drop a file. A Google Sheets “publish to web” link works below."
              onPaste={(e) => {
                const text = e.clipboardData.getData("text");
                if (text.trim()) {
                  e.preventDefault();
                  loadText(text, "paste", "Pasted table");
                }
              }}
              onChange={(e) => {
                // typed or programmatic input (no paste event): load once it looks like a table
                if (/\n.+/.test(e.target.value)) {
                  loadText(e.target.value, "paste", "Pasted table");
                  e.target.value = "";
                }
              }}
            />
            <div className="sample-row">
              <label className="ghost-btn">
                CSV file…
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                  className="vh"
                  aria-label="Load a CSV file"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) loadText(await f.text(), "file", f.name);
                    e.target.value = "";
                  }}
                />
              </label>
              <input
                className="paste-area"
                style={{ minHeight: 0, flex: 1, borderStyle: "solid", padding: "4px 6px" }}
                aria-label="Sheets URL"
                placeholder="Sheets URL"
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key !== "Enter") return;
                  const u = sheetsCsvUrl(sheetUrl);
                  if (!u.ok) {
                    setParse({
                      status: "error",
                      message: `That link is ${u.cause} — in Sheets use File → Share → Publish to web → CSV.`,
                    });
                    return;
                  }
                  const r = await fetchSheet(u.url);
                  if (r.ok) loadText(r.text, "sheets", sheetUrl);
                  else
                    setParse({
                      status: "error",
                      message: `Couldn't load the sheet: ${r.cause} (${r.detail}) — in Sheets use File → Share → Publish to web → CSV.`,
                    });
                }}
              />
            </div>
            {parse.status === "error" && (
              <p className="parse-error" role="alert">
                {parse.message}
              </p>
            )}
          </div>

          <div className="section">
            <h2 className="panel-label">
              Preview · {Math.max(preview.length - 1, 0)} of {m?.rowsTotal ?? "…"} rows
            </h2>
            <table className="preview">
              <thead>
                <tr>
                  {header.slice(0, 4).map((h, i) => (
                    <th key={`${i}-${h}`} className={numericCols.has(i) ? "num" : ""} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.slice(1).map((r, ri) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: preview rows have no identity
                  <tr key={ri}>
                    {r.slice(0, 4).map((c, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity
                      <td key={i} className={numericCols.has(i) ? "num" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {m && (
            <div className="section">
              <h2 className="panel-label">Column roles</h2>
              <ul className="chip-row">
                {m.roles.shape === "long" ? (
                  <>
                    <RoleChip from={header[m.roles.series] ?? "?"} to="Label" />
                    <RoleChip from={header[m.roles.time] ?? "?"} to="Time" />
                    <RoleChip from={header[m.roles.value] ?? "?"} to="Value" />
                  </>
                ) : (
                  <>
                    <RoleChip from={header[m.roles.time] ?? "?"} to="Time" />
                    <RoleChip from={`${m.roles.values.length} columns`} to="Series (wide)" />
                  </>
                )}
              </ul>
            </div>
          )}

          {m && m.issues.length > 0 && (
            <div className="section">
              <h2 className="panel-label">Parse notes</h2>
              <ul className="err-list">
                {m.issues.slice(0, 8).map((iss, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: issues are an ordered report
                  <li key={i} className="err-row">
                    {iss.line !== undefined && <span className="rw">Row {iss.line}</span>}
                    <span>{iss.message}</span>
                  </li>
                ))}
              </ul>
              <div className="err-foot">
                {m.issues.length > 8 ? `+${m.issues.length - 8} more · ` : ""}
                {m.rowsUsed} of {m.rowsTotal} rows charted
              </div>
            </div>
          )}

          <div className="section">
            <h2 className="panel-label">Chart type</h2>
            <div className="archetype-grid">
              {(
                [
                  ["bar-race", "Bar race", BAR_GLYPH],
                  ["line-reveal", "Line reveal", LINE_GLYPH],
                ] as const
              ).map(([id, name, glyph]) => {
                const need = needs?.[id] ?? null;
                const active = project.archetype === id;
                return (
                  <button
                    type="button"
                    key={id}
                    className={`arch-card${active ? " active" : ""}${need ? " later" : ""}`}
                    aria-pressed={active}
                    disabled={!!need}
                    onClick={() => update((p) => switchArchetype(p, id))}
                  >
                    <div className="glyph" aria-hidden="true">
                      {glyph}
                    </div>
                    <div className="name">{name}</div>
                    {need && <div className="later-note">{need}</div>}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================= STAGE (Z2) ================= */}
        <section className="panel center" aria-label="Stage">
          <div className="preset-row">
            <div className="preset-group" role="radiogroup" aria-label="Aspect">
              {(Object.keys(ASPECT_SIZE) as AspectPreset[]).map((k) => (
                <label key={k} className="preset-chip">
                  <input
                    type="radio"
                    name="aspect"
                    disabled={!ARCHETYPE_ASPECTS[project.archetype].includes(k)}
                    checked={project.layout.aspect === k}
                    onChange={() =>
                      update((p) => {
                        p.layout.aspect = k;
                      })
                    }
                  />
                  {k}
                </label>
              ))}
            </div>
            {project.archetype === "line-reveal" && (
              <span className="aspect-note" data-testid="aspect-note">
                Line reveal is 16:9 only
              </span>
            )}
            <div className="spacer" />
            <label className="guide-legend">
              <input
                type="checkbox"
                className="switch"
                aria-label="Safe guides"
                checked={guides}
                onChange={(e) => setGuides(e.target.checked)}
              />
              <span>
                <i /> Action safe 3.5%
              </span>
              <span>
                <i className="title" /> Title safe 5% · SMPTE RP 218
              </span>
            </label>
            <span className="meta mono">
              {W} × {H} · {fps.label} fps
            </span>
          </div>
          {/* guides are CSS over the canvas: never drawn into a frame, never exported */}
          <div
            className={`stage-wrap${mode === "solid" ? " solid" : ""}`}
            style={{ "--ar": W / H } as React.CSSProperties}
            data-aspect={project.layout.aspect}
          >
            <canvas
              ref={canvas}
              className="stage"
              width={W}
              height={H}
              data-backdrop={backdropKind}
              aria-label={
                data
                  ? line
                    ? `Line reveal: ${line.series.length} lines over ${data.periods.length} periods, ${data.periods[0]} to ${data.periods.at(-1)}`
                    : `Bar race: ${data.series.length - project.removed.length} series over ${data.periods.length} periods, ${data.periods[0]} to ${data.periods.at(-1)}`
                  : "Bar race"
              }
              style={{ background: backdrop }}
            />
            {guides && (
              <>
                <div className="guide action" data-testid="guide-action">
                  <span className="tag">ACTION 3.5%</span>
                </div>
                <div className="guide title" data-testid="guide-title">
                  <span className="tag">TITLE 5% · RP 218</span>
                </div>
              </>
            )}
          </div>
          {fonts !== "ready" && fonts !== "loading" && (
            <p role="alert" className="stage-alert">
              Canvas fonts did not load, so nothing is drawn (a substitute face would change every
              frame): {fonts}{" "}
              <button type="button" className="ghost-btn" onClick={() => location.reload()}>
                Reload
              </button>
            </p>
          )}
        </section>

        {/* ================= DESIGN (Z3) ================= */}
        <section className="panel right" aria-label="Design">
          <fieldset className="section">
            <legend className="panel-label">Canvas</legend>
            <div className="seg">
              {(["transparent", "solid", "none"] as const).map((k) => (
                <label key={k}>
                  <input
                    type="radio"
                    name="canvas"
                    checked={mode === k}
                    onChange={() =>
                      update((p) => {
                        p.canvas.mode = k;
                        // MC-D-004 Q3: ticker off by default on transparent, on for solid
                        p.canvas.ticker = k === "solid";
                      })
                    }
                  />
                  {k[0]!.toUpperCase() + k.slice(1)}
                </label>
              ))}
            </div>
            <div className="seg" aria-label="Ground">
              {(["dark", "light"] as const).map((v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="variant"
                    checked={project.canvas.variant === v}
                    onChange={() =>
                      update((p) => {
                        p.canvas.variant = v;
                      })
                    }
                  />
                  {mode === "solid"
                    ? v === "dark"
                      ? "Dark #0B0B0E"
                      : "Light #F5F4F0"
                    : v === "dark"
                      ? "For dark plates"
                      : "For bright plates"}
                </label>
              ))}
            </div>
            <label className="ctl-row">
              <span className="lab">Year ticker</span>
              <input
                type="checkbox"
                className="switch"
                checked={project.canvas.ticker}
                onChange={(e) =>
                  update((p) => {
                    p.canvas.ticker = e.target.checked;
                  })
                }
              />
            </label>
            {mode === "transparent" && (
              <>
                <label className="ctl-row">
                  <span>
                    <span className="lab">Checkerboard preview</span>
                    <br />
                    <span className="sub">#787878 / #9E9E9E · preview only</span>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    checked={project.canvas.checker}
                    onChange={(e) =>
                      update((p) => {
                        p.canvas.checker = e.target.checked;
                      })
                    }
                  />
                </label>
                <div className="ctl-row">
                  <span>
                    <span className="lab">Preview over your own still</span>
                    <br />
                    <span className="sub">
                      {still ? "your still · never exported" : "drop a frame from your plate"}
                    </span>
                  </span>
                  {still ? (
                    <button type="button" className="ghost-btn" onClick={() => setStill(null)}>
                      Clear
                    </button>
                  ) : (
                    <label className="ghost-btn">
                      Choose…
                      <input
                        type="file"
                        accept="image/*"
                        className="vh"
                        aria-label="Preview over your own still"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          setStill(f ? URL.createObjectURL(f) : null);
                        }}
                      />
                    </label>
                  )}
                </div>
              </>
            )}
          </fieldset>

          <div className="section">
            <div className="section-head">
              <h2 className="panel-label">Series colours</h2>
              <span className="hexlab">bound by name</span>
            </div>
            <ul className="series-list">
              {data?.series.map((s, i) => {
                const off = project.removed.includes(s.name);
                const live = data.series.length - project.removed.length;
                return (
                  <li key={s.name} className={`series-row${off ? " off" : ""}`}>
                    <span className="sq" style={{ background: fullColors[i] }} aria-hidden="true" />
                    <span className="nm" title={s.name}>
                      {s.name}
                    </span>
                    <span className="hx">{fullColors[i]?.slice(1)}</span>
                    <button
                      type="button"
                      disabled={!off && live <= 2}
                      aria-label={`${off ? "Restore" : "Remove"} ${s.name}`}
                      onClick={() =>
                        update((p) => {
                          p.removed = off
                            ? p.removed.filter((n) => n !== s.name)
                            : [...p.removed, s.name];
                        })
                      }
                    >
                      {off ? "Restore" : "Remove"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <fieldset className="section">
            <legend className="panel-label">Motion</legend>
            <div className="easing-grid">
              {(Object.keys(MOTION) as MotionPreset[]).map((k) => (
                <label className="easing-card" key={k}>
                  <input
                    type="radio"
                    name="motion"
                    checked={project.motion.preset === k}
                    onChange={() =>
                      update((p) => {
                        p.motion.preset = k;
                      })
                    }
                  />
                  <svg
                    className="curve"
                    width="32"
                    height="20"
                    viewBox="0 0 32 20"
                    aria-hidden="true"
                  >
                    <path
                      d={
                        k === "broadcast"
                          ? "M2 18 C10 18 22 2 30 2"
                          : k === "snappy"
                            ? "M2 18 C24 18 26 3 30 2"
                            : "M2 18 C12 13 20 7 30 2"
                      }
                      strokeWidth="1.5"
                      fill="none"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>
                    <span className="name">{MOTION[k].label}</span>
                    <br />
                    <span className="desc">{MOTION[k].desc}</span>
                  </span>
                </label>
              ))}
            </div>
            <div className="field-row">
              <label className="field">
                <span className="k">Duration, s</span>
                <input
                  type="number"
                  min={10}
                  max={180}
                  step={1}
                  value={project.motion.duration}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 10 && v <= 180)
                      update((p) => {
                        p.motion.duration = v;
                      });
                  }}
                />
              </label>
              {project.archetype === "line-reveal" ? (
                <div className="field">
                  <span className="k">Ease ramps</span>
                  <span className="v" data-testid="ramp-ms">
                    {Math.round(LINE_RAMPS[project.motion.preset] * 1000)}ms
                  </span>
                </div>
              ) : (
                <div className="field">
                  <span className="k">Rank swap</span>
                  <span className="v" data-testid="swap-ms">
                    {Math.round(MOTION[project.motion.preset].swap * 1000)}ms
                  </span>
                </div>
              )}
            </div>
          </fieldset>

          <fieldset className="section">
            <legend className="panel-label">Text</legend>
            {(["title", "subtitle", "source"] as const).map((k) => (
              <label className="text-slot" key={k}>
                <span>{k === "source" ? "Source line" : k[0]!.toUpperCase() + k.slice(1)}</span>
                <input
                  value={project.text[k]}
                  placeholder={k === "title" ? (data?.title ?? "") : ""}
                  maxLength={300}
                  onChange={(e) =>
                    update((p) => {
                      p.text[k] = e.target.value;
                    })
                  }
                />
              </label>
            ))}
          </fieldset>

          <details className="section help-links">
            <summary className="panel-label">About</summary>
            <span>Motionchart runs in this browser; your data never leaves it.</span>
            <span>
              Free and open source (Apache-2.0). Made by <a href={AUTHOR}>Rajan Agarwal</a>.
            </span>
            <span>
              Sample data:{" "}
              <a href="https://datacatalog.worldbank.org/search/dataset/0037712">
                World Bank, World Development Indicators
              </a>{" "}
              (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>); selected
              countries, rescaled and rounded.
            </span>
            <span>
              Fonts (SIL OFL 1.1): <a href="/licenses/fonts/Archivo-OFL.txt">Archivo</a> ·{" "}
              <a href="/licenses/fonts/ArchivoNarrow-OFL.txt">Archivo Narrow</a> ·{" "}
              <a href="/licenses/fonts/IBMPlexMono-OFL.txt">IBM Plex Mono</a> ·{" "}
              <a href="/licenses/fonts/InstrumentSans-OFL.txt">Instrument Sans</a>
            </span>
            <span>
              Muxers (MIT): <a href="/licenses/webm-muxer-MIT.txt">webm-muxer</a> ·{" "}
              <a href="/licenses/mp4-muxer-MIT.txt">mp4-muxer</a>
            </span>
          </details>
        </section>
      </div>

      {/* ================= TIMELINE (Z4) + EXPORT ================= */}
      <div className="bottom">
        <TimelineBar
          total={total}
          frame={shown}
          fps={fps}
          holdIn={Math.round(project.timeline.holdIn * fps.fps)}
          holdOut={Math.round(project.timeline.holdOut * fps.fps)}
          loop={project.timeline.loop}
          playing={playing}
          onSeek={(f) => {
            setPlaying(false);
            setFrame(f);
          }}
          onFps={(o) => {
            // keep the playhead at the same time when the rate changes
            setFrame((f) => Math.round((f / fps.fps) * o.fps));
            update((p) => {
              p.timeline.fps = o.id;
            });
          }}
          onHolds={(i, o) =>
            update((p) => {
              p.timeline.holdIn = Math.min(i / fps.fps, 10);
              // a line reveal's tail hold is never under 2.5 s (MC-D-019)
              p.timeline.holdOut = Math.max(
                Math.min(o / fps.fps, 10),
                p.archetype === "line-reveal" ? LINE_TAIL_MIN : 0,
              );
            })
          }
          onLoop={(l) =>
            update((p) => {
              p.timeline.loop = l;
            })
          }
          onPlay={() => setPlaying((v) => !v)}
        />
        <button
          type="button"
          className="btn-export"
          disabled={!spec || fonts !== "ready"}
          onClick={() => {
            setPlaying(false);
            setExporting(true);
          }}
        >
          Export
        </button>
      </div>
      {exporting && spec && (
        <ExportModal spec={spec} name={project.name} onClose={() => setExporting(false)} />
      )}
    </div>
  );
}

function RoleChip({ from, to }: { from: string; to: string }) {
  return (
    <li className="map-chip">
      <span className="from">{from}</span>
      <span className="arrow" aria-hidden="true">
        →
      </span>
      <span className="vh">maps to</span>
      <span className="to">{to}</span>
      <span className="ok">{CHECK}</span>
    </li>
  );
}
