export const stages = ["Now", "Next", "Later"] as const;
export type Stage = (typeof stages)[number];
export const areas = ["Workbench", "Planner", "Extensions", "Cloud"] as const;
export type Area = (typeof areas)[number];
export interface RoadmapItem {
  title: string;
  summary: string;
  stage: Stage;
  area: Area;
}

// Public copy only. Project tickets and internal plans stay in Planner.
export const roadmap: RoadmapItem[] = [
  {
    title: "Saved workspace layouts",
    summary: "Save a layout for each task and restore your tabs and panels together.",
    stage: "Now",
    area: "Workbench",
  },
  {
    title: "Pick up on another device",
    summary: "Follow a live session from a second computer and continue the conversation there.",
    stage: "Now",
    area: "Cloud",
  },
  {
    title: "Branch a conversation",
    summary: "Try a different approach from any reply without losing the original thread.",
    stage: "Now",
    area: "Workbench",
  },
  {
    title: "Workspaces by device",
    summary: "Browse files and see which sessions are running on each of your devices.",
    stage: "Next",
    area: "Cloud",
  },
  {
    title: "Design reviews in Canvas",
    summary: "Compare design proposals side by side and leave feedback on a specific frame.",
    stage: "Next",
    area: "Extensions",
  },
  {
    title: "Shared project templates",
    summary: "Start a new project with your team’s tools, ticket types and workflows already in place.",
    stage: "Later",
    area: "Planner",
  },
  {
    title: "Extension collections",
    summary: "Bundle the extensions you use together and share the collection with one link.",
    stage: "Later",
    area: "Extensions",
  },
];
