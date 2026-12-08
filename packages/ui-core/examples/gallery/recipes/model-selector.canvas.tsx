/** @jsxImportSource @emotion/react */
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChatComposer } from "@pstdio/ui-core/components";
import { useState } from "react";
import { Gallery } from "../gallery-frame";
import { SampleModelControls } from "../model-controls";

export default { title: "Recipes/Model selector", fullscreen: true } satisfies CanvasMeta;

const Composer = ({ loading, disabled }: { loading: boolean; disabled: boolean }) => {
  const [draft, setDraft] = useState("");
  return (
    <ChatComposer
      draft={draft}
      onDraftChange={setDraft}
      sessionControls={<SampleModelControls loading={loading} disabled={disabled} />}
      onSend={() => {}}
    />
  );
};

export const ModelSelector = {
  name: "Model selector",
  args: { loading: false, disabled: false },
  controls: { loading: { type: "boolean", label: "Loading models" }, disabled: { type: "boolean", label: "Disabled" } },
  render: ({ loading, disabled }, { theme }) => (
    <Gallery canvasTheme={theme} fill>
      <div css={{ alignSelf: "end", padding: "var(--pstdio-panel-padding)" }}>
        <Composer loading={loading} disabled={disabled} />
      </div>
    </Gallery>
  ),
} satisfies CanvasFrame;
