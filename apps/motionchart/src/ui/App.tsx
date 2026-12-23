// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// A narrow screen starts on PhoneView; widening it opens the editor. Once the editor is open it stays, so shrinking the
// window can never throw away a project or an export that is running.
import { useEffect, useState } from "react";
import { Editor } from "./Editor";
import { PhoneView } from "./PhoneView";

export const WIDE = "(min-width: 1024px)";

export function App() {
  const [editor, setEditor] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    if (editor) return;
    const q = matchMedia(WIDE);
    const on = () => q.matches && setEditor(true);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, [editor]);
  return editor ? <Editor /> : <PhoneView />;
}
