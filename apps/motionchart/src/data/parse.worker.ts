// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Parse + map off the main thread (02-ux Z1: "UI responsive (worker)"). The pipeline is mapCsv.
import { mapCsv } from "./mapping";

self.onmessage = (e: MessageEvent<{ id: number; text: string }>) => {
  self.postMessage({ id: e.data.id, result: mapCsv(e.data.text) });
};
