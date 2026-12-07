import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useEffect, useRef, useState } from "react";

const MarkdownFocus = () => {
  const [state, setState] = useState<"closed" | "loading" | "ready">("closed");
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state !== "loading") return;
    const handle = setTimeout(() => setState("ready"), 1200);
    return () => clearTimeout(handle);
  }, [state]);
  return (
    <div className="dashboard-stack" style={{ width: "100%", maxWidth: "48rem" }}>
      <div style={{ display: "flex", flexDirection: "row", gap: "var(--ui-spacing)" }}>
        <SdkButton
          onClick={() => {
            panel.current?.focus();
            setState("loading");
          }}
        >
          Open note
        </SdkButton>
        <SdkInput aria-label="Another field" placeholder="Another field" />
      </div>
      <div ref={panel} tabIndex={-1} style={{ height: "calc(var(--ui-spacing) * 64)" }}>
        {state === "loading" && "Opening note…"}
        {state === "ready" && (
          <LazyMarkdownEditor
            focusOnOpen={(root) => root.ownerDocument.activeElement === panel.current}
            defaultState=""
            isEditable
          />
        )}
      </div>
    </div>
  );
};

export default {
  title: "UI V1/Product/Workbench/File editor/Markdown focus",
  component: MarkdownFocus,
} satisfies CanvasMeta;

export const StartTyping: CanvasFrame = {
  description:
    "Open a note and start typing when it appears. Focus the other field while the note opens to keep typing there.",
};
