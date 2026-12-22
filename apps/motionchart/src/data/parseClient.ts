// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Main-thread side of parse.worker.ts: one lazily created worker, requests matched by id.
import type { mapCsv } from "./mapping";

type Result = ReturnType<typeof mapCsv>;
let worker: Worker | null = null;
let next = 0;
const pending = new Map<number, (r: Result) => void>();

export function parseInWorker(text: string): Promise<Result> {
  worker ??= new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; result: Result }>) => {
    pending.get(e.data.id)?.(e.data.result);
    pending.delete(e.data.id);
  };
  const id = next++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    worker!.postMessage({ id, text });
  });
}
