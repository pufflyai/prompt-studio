import type { CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createResourcePagesWorkbench } from "./resource-pages.fixture";
import { Workbench } from "./workbench";

export default {
  title: "UI V1/Product/Workbench/Panels/Movable resource pages",
  description:
    "Open Collection to switch views in its tab tray beneath the page breadcrumb. Open a record from Home to compare the standalone page.",
  fullscreen: true,
} satisfies CanvasMeta;

export const Interactive = () => {
  const [example] = useState(createResourcePagesWorkbench);
  return (
    <div className="dashboard-stack" style={{ height: "100dvh", minHeight: 0 }}>
      <div
        className="dashboard-row"
        style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-md)", flexShrink: "0", flexWrap: "wrap" }}
      >
        <SdkButton data-size="xs" onClick={example.home}>
          Open Home
        </SdkButton>
        <SdkButton data-size="xs" onClick={example.tabs}>
          Open tabbed page
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => example.open("A")}>
          Open A in Main
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => example.open("B")}>
          Open B in Main
        </SdkButton>
        <SdkButton data-size="xs" onClick={example.create} title="Alt+Shift+N">
          New record
        </SdkButton>
        <SdkButton data-size="xs" onClick={example.link}>
          Open B link
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => example.togglePanel("side")}>
          Toggle Side
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => example.togglePanel("secondary")}>
          Toggle Bottom
        </SdkButton>
      </div>
      <div style={{ flex: "1", minHeight: 0 }}>
        <Workbench workbench={example.workbench} />
      </div>
    </div>
  );
};
