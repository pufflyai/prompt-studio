import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createHostEventPublisher, ExtensionFrame } from "pstdio-extensions/bridge/host";
import runtimeScript from "pstdio-extensions/bridge/webview-runtime.bundle.js?raw";
import { renderInlineExtensionRuntimeHtml } from "pstdio-extensions/bridge/webview-runtime-html";
import { useEffect, useState } from "react";

const runtimeUrl = URL.createObjectURL(
  new Blob([renderInlineExtensionRuntimeHtml(runtimeScript)], { type: "text/html" }),
);
const moduleSource = `export default { async mount(root, _host, props) {
  root.innerHTML = '<p id="range"></p><p id="mounted">pending</p><button>Finish mount</button>';
  const draw = () => root.querySelector('#range').textContent = props.get().pageParams.range;
  draw();
  const dispose = props.subscribe(draw);
  await new Promise(resolve => root.querySelector('button').onclick = resolve);
  root.querySelector('#mounted').textContent = 'done';
  return dispose;
} };`;
const moduleUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(moduleSource)}`;
const view = {
  id: "pending-props",
  label: "Pending props",
  extensionId: "test.pending-props",
  webview: { runtimeUrl, moduleUrl, styles: [] },
};

const PendingExtensionProps = () => {
  const [frameProps, setFrameProps] = useState({ pageParams: { range: "now-6h" } });
  const [activeView, setActiveView] = useState(view);
  const [hostEvents] = useState(createHostEventPublisher);
  const [disconnects, setDisconnects] = useState(0);
  useEffect(() => hostEvents.onDisconnect(() => setDisconnects((count) => count + 1)), [hostEvents]);
  const replaceUrl = (field: "runtimeUrl" | "moduleUrl") =>
    setActiveView((current) => ({
      ...current,
      webview: { ...current.webview, [field]: `${current.webview[field]}#next` },
    }));
  const range = frameProps.pageParams.range;
  const [committedRange, setCommittedRange] = useState(range);
  // Child passive effects run before this marker is published. The guest stays
  // pending until the test observes this host commit and explicitly releases it.
  useEffect(() => setCommittedRange(range), [range]);
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-xl)", height: "100%", padding: "var(--pstdio-space-xl)" }}
    >
      <SdkButton onClick={() => setFrameProps({ pageParams: { range: "now-24h" } })}>Update host props</SdkButton>
      <output aria-label="Committed host range">{committedRange}</output>
      <SdkButton onClick={() => replaceUrl("runtimeUrl")}>Replace guest runtime</SdkButton>
      <SdkButton onClick={() => replaceUrl("moduleUrl")}>Replace guest module</SdkButton>
      <p data-testid="guest-disconnects">{disconnects}</p>
      <div style={{ flex: "1", minHeight: 0 }}>
        <ExtensionFrame
          title="Pending props"
          theme="dark"
          view={activeView}
          hostEvents={hostEvents}
          props={frameProps}
        />
      </div>
    </div>
  );
};

const meta = {
  title: "UI V1/Product/Workbench/Pending extension props",
  component: PendingExtensionProps,
  fullscreen: true,
} satisfies CanvasMeta<typeof PendingExtensionProps>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const DuringMount: Story = {
  id: "pstdio-workbench-reference-core-api-pending-extension-props--during-mount",
};
