/** @jsxImportSource @emotion/react */

import { Button, Resizable, ResizableHandle, ResizablePanel } from "@pstdio/ui-core/components";
import { useState } from "react";
import { TextField } from "./fields";
import { muted, stack } from "./layout";

const panelRows = ["Prompt settings", "Run history", "Validation notes"];
export const SplitPanel = () => {
  const [selected, setSelected] = useState(panelRows[2]);
  return (
    <Resizable
      aria-label="Panel layout"
      css={{
        minBlockSize: "var(--pstdio-panel-min-height)",
        border: "var(--pstdio-border-width) solid var(--ui-border)",
      }}
    >
      <ResizablePanel defaultSize={35} minSize={25} css={{ padding: "var(--pstdio-space-lg)" }}>
        <nav aria-label="Panel index" css={stack}>
          {panelRows.map((entry) => (
            <Button
              key={entry}
              data-variant={entry === selected ? "solid" : undefined}
              onClick={() => setSelected(entry)}
            >
              {entry}
            </Button>
          ))}
        </nav>
      </ResizablePanel>
      <ResizableHandle aria-label="Resize panel index" />
      <ResizablePanel defaultSize={65} minSize={35} css={{ padding: "var(--pstdio-space-lg)" }}>
        <article css={stack}>
          <h3>{selected}</h3>
          <p css={muted}>Change the selected panel or resize the divider with the mouse or arrow keys.</p>
          <TextField key={selected} label="Note" initial="Ready for review" />
        </article>
      </ResizablePanel>
    </Resizable>
  );
};
