import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { PerformanceMeter } from "./performance-meter";
import {
  backendSnapshot,
  browserSnapshot,
  reconnectingSnapshot,
  smoothSnapshot,
  underLoadSnapshot,
} from "./performance-snapshot.fixtures";

const snapshots = {
  "Backend CPU and memory": backendSnapshot,
  Reconnecting: reconnectingSnapshot,
  "Frame rate only": smoothSnapshot,
  "High CPU": underLoadSnapshot,
  "Browser tab": browserSnapshot,
};

export default { title: "Extensions/Performance/Status meter" } satisfies CanvasMeta;
export const Backend = {
  id: "extensions-performance-meter--backend",
  name: "Status meter",
  args: { reading: "Backend CPU and memory" },
  controls: { reading: { type: "select", options: Object.keys(snapshots).map((value) => ({ value, label: value })) } },
  render: ({ reading }) => (
    <Box layerStyle="statusBarItem" h="6" bg="bg.subtle" display="inline-flex">
      <PerformanceMeter snapshot={snapshots[reading]} />
    </Box>
  ),
} satisfies CanvasFrame<{ reading: keyof typeof snapshots }>;
