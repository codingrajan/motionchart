// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Autosave to localStorage (04 §2; 02-ux Z6; 05 "this browser only"). One key; the copy is validated like any .mchart,
// so a damaged autosave loads nothing rather than half a project. Storage is passed in (null where the browser denies it).
import { type Project, parseProject, serializeProject } from "./schema";

export const AUTOSAVE_KEY = "motionchart:autosave";

export type SaveState = { ok: true; at: Date } | { ok: false } | null;

export function readAutosave(s: Storage | null): Project | null {
  try {
    const text = s?.getItem(AUTOSAVE_KEY);
    if (!text) return null;
    const r = parseProject(text);
    return r.ok ? r.project : null;
  } catch {
    return null;
  }
}

export function writeAutosave(s: Storage | null, p: Project, at: Date): SaveState {
  try {
    if (!s) return { ok: false };
    s.setItem(AUTOSAVE_KEY, serializeProject(p));
    return { ok: true, at };
  } catch {
    return { ok: false };
  }
}

export function clearAutosave(s: Storage | null): SaveState {
  try {
    s?.removeItem(AUTOSAVE_KEY);
  } catch {
    // nothing stored, or storage refused: either way there is nothing to keep
  }
  return null;
}

const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function autosaveNote(s: SaveState): string {
  if (s === null) return "not saved yet — this browser only";
  return s.ok
    ? `saved locally ${hhmm(s.at)} — this browser only`
    : "not saved — this browser refused storage; use Save";
}

// window.localStorage throws in some privacy modes; the app treats that as "no storage".
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
