import { Box, Button, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame } from "@pstdio/canvas";
import { Switch } from "@pstdio/ui";
import { useState } from "react";
import { PerformanceActionFeedback } from "./performance-action-feedback.examples";
import { PerformanceMeter } from "./performance-meter";
import { PerformancePopoverContent, type PerformancePopoverContentProps } from "./performance-popover-content";
import {
  backendSnapshot,
  browserSnapshot,
  catalogWaitSnapshot,
  collectingSnapshot,
  loadFrameRate,
  manyExtensionsSnapshot,
  reconnectingSnapshot,
  restartedSnapshot,
  sharedProcessSnapshot,
  smoothSnapshot,
  underLoadSnapshot,
} from "./performance-snapshot.fixtures";

export default { title: "Extensions/Performance/Overview" };

const actions = {
  onCopy: () => undefined,
  onDismissActionError: () => undefined,
  onPause: () => undefined,
  onResume: () => undefined,
};
const backend = {
  Backend: backendSnapshot,
  "Catalog wait": catalogWaitSnapshot,
  Reconnecting: reconnectingSnapshot,
};
const readings = {
  ...backend,
  "Frame rate only": smoothSnapshot,
  "Sustained CPU": underLoadSnapshot,
  "Browser tab": browserSnapshot,
};
const snapshots = {
  Smooth: smoothSnapshot,
  "Under load": { ...underLoadSnapshot, frameRate: loadFrameRate },
  "Extension paused": { ...smoothSnapshot, pausedExtensionIds: ["installed-motion"] },
  "Many extensions": manyExtensionsSnapshot,
  Collecting: collectingSnapshot,
  "Browser tab": browserSnapshot,
  "GPU busy": {
    ...smoothSnapshot,
    processes: smoothSnapshot.processes.map((process) =>
      process.role === "gpu" ? { ...process, cpuPercent: 92, averageCpuPercent: 92, sustainedHighCpu: true } : process,
    ),
  },
  ...backend,
  "Backend restarted": restartedSnapshot,
  "Shared process": sharedProcessSnapshot,
};
const reading = (values: object) =>
  ({
    type: "select",
    label: "Reading",
    options: Object.keys(values).map((value) => ({ value, label: value })),
  }) as const;
export const StatusMeter = {
  args: { reading: "Backend" },
  controls: { reading: reading(readings) },
  render: ({ reading }: { reading: keyof typeof readings }) => (
    <Box layerStyle="statusBarItem" h="6" bg="bg.subtle" display="inline-flex">
      <PerformanceMeter snapshot={readings[reading]} />
    </Box>
  ),
};
const popover = {
  decorators: [
    (Story) => (
      <Box width="performance-popover" borderWidth="1px" borderColor="border" bg="bg">
        <Story />
      </Box>
    ),
  ],
} satisfies CanvasFrame;
export const Smooth = {
  ...popover,
  name: "Popover",
  args: { reading: "Smooth" },
  controls: { reading: reading(snapshots) },
  render: ({ reading }: { reading: keyof typeof snapshots }) => (
    <PerformancePopoverContent {...actions} snapshot={snapshots[reading]} />
  ),
};
export const CpuUnavailable = {
  ...popover,
  name: "CPU unavailable",
  render: () => (
    <PerformancePopoverContent
      {...actions}
      snapshot={undefined}
      error="Rejected desktop IPC from an untrusted sender"
    />
  ),
};
export const Copied = {
  ...popover,
  render: () => <PerformancePopoverContent {...actions} snapshot={backendSnapshot} copied />,
};
export const ShortViewport = {
  ...popover,
  name: "Short viewport",
  description: "Long readings scroll at the window edge while the header and footer stay in view.",
  args: { failed: false },
  controls: { failed: { type: "boolean", label: "Action failed" } },
  render: ({ failed }: { failed: boolean }) => (
    <Box height="xs" display="flex" flexDirection="column" minH="0">
      <PerformancePopoverContent
        {...actions}
        snapshot={manyExtensionsSnapshot}
        renderOverlay={{
          state: { supported: true, enabled: false, scope: "workbench" },
          onEnabledChange: () => undefined,
        }}
        actionError={
          failed
            ? { message: "Performance controls require a local user interaction", source: "render-overlay" }
            : undefined
        }
      />
    </Box>
  ),
};
export const PerformanceActionsPending = { name: "Pending actions", render: () => <PerformanceActionFeedback /> };
const RenderHighlightingDesign = () => {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(true);
  const [supported, setSupported] = useState(true);
  return (
    <Stack gap="sm">
      <Switch checked={supported} onCheckedChange={({ checked }) => setSupported(checked)}>
        Supported build
      </Switch>
      <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>
        {open ? "Close popover" : "Open popover"}
      </Button>
      {open ? (
        <Stack gap="sm">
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
        </Stack>
      ) : (
        <Text textStyle="label/S/regular">
          {enabled && supported ? "Workbench highlighting stays active" : "Highlighting off"}
        </Text>
      )}
    </Stack>
  );
};
export const ReactRenderHighlighting = {
  ...popover,
  id: "extensions-performance-popover--react-render-highlighting",
  render: () => <RenderHighlightingDesign />,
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
export const ExtensionResuming = {
  ...popover,
  id: "settings-developer-tools-performance-popover--extension-resuming",
  render: () => <ResumingExtension {...actions} snapshot={smoothSnapshot} />,
};
