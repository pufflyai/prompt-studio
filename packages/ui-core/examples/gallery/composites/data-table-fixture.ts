const statuses = ["Ready", "Review", "Running"] as const;
type ReleaseStatus = (typeof statuses)[number];

export interface ReleaseRow {
  id: string;
  change: string;
  owner: string;
  status: ReleaseStatus;
  due: string;
  dueOrder: number;
}

export const releaseRows: ReleaseRow[] = [
  {
    id: "gallery",
    change: "Refresh foundations gallery",
    owner: "Design systems",
    status: "Ready",
    due: "Today",
    dueOrder: 1,
  },
  { id: "tabs", change: "Review dense tab states", owner: "Workbench", status: "Review", due: "Tomorrow", dueOrder: 2 },
  {
    id: "inputs",
    change: "Patch input hover border",
    owner: "UI package",
    status: "Running",
    due: "Friday",
    dueOrder: 3,
  },
  {
    id: "icons",
    change: "Verify file and interface icons",
    owner: "Design systems",
    status: "Review",
    due: "Friday",
    dueOrder: 3,
  },
  {
    id: "menus",
    change: "Test menus with keyboard navigation",
    owner: "UI package",
    status: "Running",
    due: "Tomorrow",
    dueOrder: 2,
  },
  {
    id: "calendar",
    change: "Review the week calendar",
    owner: "Design systems",
    status: "Ready",
    due: "Monday",
    dueOrder: 4,
  },
  {
    id: "tree",
    change: "Test nested tree navigation",
    owner: "Workbench",
    status: "Review",
    due: "Friday",
    dueOrder: 3,
  },
  {
    id: "contrast",
    change: "Verify contrast across themes",
    owner: "Design systems",
    status: "Running",
    due: "Monday",
    dueOrder: 4,
  },
  {
    id: "editor",
    change: "Test Markdown editor controls",
    owner: "UI package",
    status: "Review",
    due: "Today",
    dueOrder: 1,
  },
  {
    id: "board",
    change: "Review Kanban list and board modes",
    owner: "Workbench",
    status: "Ready",
    due: "Tuesday",
    dueOrder: 5,
  },
  {
    id: "metrics",
    change: "Check visualization labels",
    owner: "UI package",
    status: "Review",
    due: "Tuesday",
    dueOrder: 5,
  },
  {
    id: "canvas",
    change: "Verify drawing layers and zoom",
    owner: "Design systems",
    status: "Ready",
    due: "Friday",
    dueOrder: 3,
  },
  {
    id: "workflow",
    change: "Validate workflow connections",
    owner: "Workbench",
    status: "Running",
    due: "Monday",
    dueOrder: 4,
  },
  {
    id: "notes",
    change: "Proofread release notes",
    owner: "Workbench",
    status: "Review",
    due: "Wednesday",
    dueOrder: 6,
  },
  {
    id: "shots",
    change: "Capture representative previews",
    owner: "Design systems",
    status: "Running",
    due: "Wednesday",
    dueOrder: 6,
  },
  { id: "build", change: "Run the package build", owner: "UI package", status: "Ready", due: "Today", dueOrder: 1 },
];
