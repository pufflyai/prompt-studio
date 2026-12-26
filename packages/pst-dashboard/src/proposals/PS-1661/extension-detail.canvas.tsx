import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ExtensionDetail } from "./extension-detail";

export default {
  title: "Proposals/PS-1661 Extension details",
  description: "Explore extension details without leaving the dialog. Changes stay in this preview.",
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

export const Foldouts: CanvasFrame<typeof ExtensionDetail> = {
  name: "Expand in place",
  description: "Review project access, then open Commands to copy a command directly.",
  render: ExtensionDetail,
};
