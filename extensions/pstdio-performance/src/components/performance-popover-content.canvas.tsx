import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button } from "@ui-sdk/react/button";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { useId, useState } from "react";
import { PerformancePopoverContent, type PerformancePopoverContentProps } from "./performance-popover-content";
import {
  backendSnapshot,
  browserSnapshot,
  collectingSnapshot,
  loadFrameRate,
  manyExtensionsSnapshot,
  reconnectingSnapshot,
  restartedSnapshot,
  sharedProcessSnapshot,
  smoothSnapshot,
  underLoadSnapshot,
} from "./performance-snapshot.fixtures";

const meta = {
  title: "Extensions/Prompt Studio Performance Monitoring/Popover",
  component: PerformancePopoverContent,
  args: {
    onCopy: () => undefined,
    onDismissActionError: () => undefined,
    onPause: () => undefined,
    onResume: () => undefined,
  },
  decorators: [
    (Story) => (
      <div
        style={{
          width: "23.75rem",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--ui-border)",
          backgroundColor: "var(--ui-background)",
        }}
      >
        <Story />
      </div>
    ),
  ],
} satisfies CanvasMeta<typeof PerformancePopoverContent>;
export default meta;
type Story = CanvasFrame<typeof meta>;
const RenderHighlightingDesign = () => {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(true);
  const [supported, setSupported] = useState(true);
  const supportedId = useId();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
      <label className="performance-switch" htmlFor={supportedId}>
        <Switch id={supportedId} checked={supported} onCheckedChange={setSupported}>
          <SwitchThumb />
        </Switch>
        <span>Supported build</span>
      </label>
      <Button data-size="sm" data-variant="ghost" onClick={() => setOpen(!open)}>
        {open ? "Close popover" : "Open popover"}
      </Button>
      {open ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
          <PerformancePopoverContent
            snapshot={smoothSnapshot}
            onCopy={() => {}}
            onDismissActionError={() => {}}
            onPause={() => {}}
            onResume={() => {}}
            renderOverlay={{
              state: { supported, enabled: enabled && supported, scope: "workbench" },
              onEnabledChange: setEnabled,
            }}
          />
        </div>
      ) : (
        <span className="performance-small">
          {enabled && supported ? "Workbench highlighting stays active" : "Highlighting off"}
        </span>
      )}
    </div>
  );
};
export const ReactRenderHighlighting: Story = {
  id: "extensions-performance-popover--react-render-highlighting",
  render: () => <RenderHighlightingDesign />,
};
export const Smooth: Story = {
  id: "settings-developer-tools-performance-popover--smooth",
  args: { snapshot: smoothSnapshot },
};
export const UnderLoad: Story = {
  id: "settings-developer-tools-performance-popover--under-load",
  args: { snapshot: { ...underLoadSnapshot, frameRate: loadFrameRate } },
};
export const ExtensionPaused: Story = {
  id: "settings-developer-tools-performance-popover--extension-paused",
  args: { snapshot: { ...smoothSnapshot, pausedExtensionIds: ["installed-motion"] } },
};
const ResumingExtension = (props: PerformancePopoverContentProps) => {
  const [resumed, setResumed] = useState(false);
  return (
    <PerformancePopoverContent
      {...props}
      snapshot={{ ...smoothSnapshot, processes: [], pausedExtensionIds: resumed ? [] : ["installed-motion"] }}
      onResume={() => setResumed(true)}
    />
  );
};
export const ExtensionResuming: Story = {
  id: "settings-developer-tools-performance-popover--extension-resuming",
  render: (args) => <ResumingExtension {...args} />,
};
export const ManyExtensions: Story = {
  id: "settings-developer-tools-performance-popover--many-extensions",
  args: { snapshot: manyExtensionsSnapshot },
};
export const ShortViewport: Story = {
  id: "extensions-performance-popover--short-viewport",
  args: {
    snapshot: manyExtensionsSnapshot,
    renderOverlay: {
      state: { supported: true, enabled: false, scope: "workbench" },
      onEnabledChange: () => undefined,
    },
  },
  decorators: [
    (Story) => (
      <div style={{ height: "20rem", display: "flex", flexDirection: "column", minHeight: 0 }}>
        <Story />
      </div>
    ),
  ],
};
export const AllExtensions: Story = {
  id: "settings-developer-tools-performance-popover--all-extensions",
  args: { snapshot: manyExtensionsSnapshot },
};
export const Collecting: Story = {
  id: "settings-developer-tools-performance-popover--collecting",
  args: { snapshot: collectingSnapshot },
};
export const CpuUnavailable: Story = {
  id: "settings-developer-tools-performance-popover--cpu-unavailable",
  args: { snapshot: undefined, error: "Rejected desktop IPC from an untrusted sender" },
};
export const BrowserTab: Story = {
  id: "settings-developer-tools-performance-popover--browser-tab",
  args: { snapshot: browserSnapshot },
};
// A helper process, such as the GPU, can raise the warning too.
export const GpuBusy: Story = {
  id: "settings-developer-tools-performance-popover--gpu-busy",
  args: {
    snapshot: {
      ...smoothSnapshot,
      processes: smoothSnapshot.processes.map((process) =>
        process.role === "gpu"
          ? { ...process, cpuPercent: 92, averageCpuPercent: 92, sustainedHighCpu: true }
          : process,
      ),
    },
  },
};
export const Backend: Story = {
  id: "extensions-performance-popover--backend",
  args: { snapshot: backendSnapshot },
};
export const BackendReconnecting: Story = {
  id: "extensions-performance-popover--backend-reconnecting",
  args: { snapshot: reconnectingSnapshot },
};
export const BackendRestarted: Story = {
  id: "extensions-performance-popover--backend-restarted",
  args: { snapshot: restartedSnapshot },
};
export const Copied: Story = {
  id: "extensions-performance-popover--copied",
  args: { snapshot: backendSnapshot, copied: true },
};
export const SharedProcess: Story = {
  id: "extensions-performance-popover--shared-process",
  args: { snapshot: sharedProcessSnapshot },
};
export const ActionFailed: Story = {
  id: "extensions-performance-popover--action-failed",
  args: {
    ...ShortViewport.args,
    actionError: { message: "Performance controls require a local user interaction", source: "render-overlay" },
  },
  decorators: ShortViewport.decorators,
};
