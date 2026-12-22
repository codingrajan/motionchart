// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Autosave (02-ux Z6, 05): one localStorage key; the note says "this browser only"; a refused write says so, never silent.
import { describe, expect, it } from "vitest";
import { AUTOSAVE_KEY, autosaveNote, readAutosave, writeAutosave } from "./autosave";
import { defaultProject, serializeProject } from "./schema";

function mem(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}
const p = defaultProject("a,b\n1,2\n");
const at = new Date(2026, 8, 26, 12, 4);

describe("autosave", () => {
  it("writes the project under one key and reads it back through the schema", () => {
    const s = mem();
    expect(writeAutosave(s, p, at)).toEqual({ ok: true, at });
    expect(s.getItem(AUTOSAVE_KEY)).toBe(serializeProject(p));
    expect(readAutosave(s)).toEqual(p);
  });
  it("nothing stored, or a damaged copy, reads as nothing (the sample loads instead)", () => {
    const s = mem();
    expect(readAutosave(s)).toBeNull();
    s.setItem(AUTOSAVE_KEY, "{broken");
    expect(readAutosave(s)).toBeNull();
  });
  it("a refused write (quota, private mode) is reported, not swallowed", () => {
    const s = mem();
    s.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(writeAutosave(s, p, at)).toEqual({ ok: false });
    expect(readAutosave(null)).toBeNull(); // storage itself unavailable
    expect(writeAutosave(null, p, at)).toEqual({ ok: false });
  });
  it("the note names the time and 'this browser only'; a failure tells you to use Save", () => {
    expect(autosaveNote({ ok: true, at })).toBe("saved locally 12:04 — this browser only");
    expect(autosaveNote({ ok: false })).toBe("not saved — this browser refused storage; use Save");
    expect(autosaveNote(null)).toBe("not saved yet — this browser only");
  });
});
