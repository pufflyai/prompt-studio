import { advance, capture } from "./decisions";

export const tabCanvas = "examples/tabs.canvas.tsx";
export const tabProposal = {
  question: "Keep every tab within reach.",
  domain: "Navigation",
  context:
    "In Prompt Studio, each open page has a tab across the top of its panel. When someone opens several pages side by side, a narrow panel can push the selected tab out of sight. A reader then has to scroll sideways just to find the page they are working on.",
  authority: "Human approval" as const,
  category: "Visual system" as const,
  choice:
    "Shrink tabs before moving the extra ones into a (…) menu so that people can reach every open page without scrolling. Keep the selected tab visible and preserve the original order.",
  rationale: "A user should be able to reach every tab without scrolling. Hiding some labels costs one extra click.",
  alternative: "Keep tabs in a scrollable row so that more labels stay readable at full size.",
  ref: "D-005",
  conflict: "Keep tabs in one scrollable row and preserve their order.",
  canvas: tabCanvas,
};
export const tabExample = (id: string, workspaceId: string) =>
  advance(capture(id, workspaceId, "Make every open tab reachable without scrolling."), {
    type: "propose",
    proposal: tabProposal,
  });
