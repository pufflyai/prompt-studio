import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ExtensionDetail } from "./extension-detail";

export default {
  title: "Proposals/PS-1661 Extension details",
  description: "Compare three ways to explore the same extension. All changes stay in this frame.",
  component: ExtensionDetail,
  fullscreen: true,
  args: { scenario: "installed", narrow: false },
  controls: {
    scenario: {
      type: "select",
      label: "Extension state",
      options: [
        { value: "installed", label: "Installed" },
        { value: "available", label: "Available to install" },
        { value: "update", label: "Update available" },
        { value: "failed", label: "Failed to load" },
      ],
    },
    narrow: { type: "boolean", label: "Narrow dialog" },
  },
} satisfies CanvasMeta<typeof ExtensionDetail>;

type Frame = CanvasFrame<typeof ExtensionDetail>;

export const Foldouts: Frame = {
  name: "A · Expand in place",
  description: "Open Commands to copy a command directly. Turn on Show IDs to see identifiers across categories.",
  args: { layout: "foldouts" },
};

export const Preview: Frame = {
  name: "B · Preview first",
  description: "Switch between the board and list, then follow a category into Contributions or review access.",
  args: { layout: "preview" },
};

export const Directory: Frame = {
  name: "C · Searchable directory",
  description: "Search across categories or choose one. Copy commands from the list and turn on Show IDs when needed.",
  args: { layout: "directory" },
};
