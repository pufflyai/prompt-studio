export const paneLabels = { main: "Main", side: "Side", bottom: "Bottom" } as const;
export type Pane = keyof typeof paneLabels;
export type OptionalPane = Exclude<Pane, "main">;

export type ResourceKind = "note" | "session" | "activity" | "output";
export interface Resource {
  id: string;
  title: string;
  kind: ResourceKind;
  text?: string;
}

export const initialResources: Resource[] = [
  {
    id: "release",
    title: "Release notes",
    kind: "note",
    text: `# UI Core release

The Workbench preview brings the release notes, review session, and validation output together.

## Ready for review

- Shared controls inherit the active theme.
- Navigation, tabs, and panels can be rearranged.
- The release checklist tracks the final checks.`,
  },
  {
    id: "checklist",
    title: "Release checklist",
    kind: "note",
    text: "# Release checklist\n\n- [x] Review the component gallery\n- [ ] Verify keyboard navigation\n- [ ] Review the release notes",
  },
  {
    id: "handoff",
    title: "Handoff notes",
    kind: "note",
    text: "# Handoff\n\nKeep the review session open while you update the release notes.",
  },
  { id: "session", title: "Review session", kind: "session" },
  { id: "activity", title: "Review activity", kind: "activity" },
  { id: "output", title: "Output", kind: "output" },
];

interface Placement {
  tabs: string[];
  active: string | null;
}

export interface WorkbenchLayout {
  panes: Record<Pane, Placement>;
  visible: Record<OptionalPane, boolean>;
  history: string[];
  cursor: number;
}

export const initialLayout: WorkbenchLayout = {
  panes: {
    main: { tabs: ["release", "checklist"], active: "release" },
    side: { tabs: ["session"], active: "session" },
    bottom: { tabs: ["output"], active: "output" },
  },
  visible: { side: true, bottom: false },
  history: ["release"],
  cursor: 0,
};

export const panes = Object.keys(paneLabels) as Pane[];

const removeTab = ({ tabs, active }: Placement, id: string): Placement => {
  const index = tabs.indexOf(id);
  if (index < 0) return { tabs, active };
  return {
    tabs: tabs.filter((tab) => tab !== id),
    active: active === id ? (tabs[index + 1] ?? tabs[index - 1] ?? null) : active,
  };
};

export const closeResource = (state: WorkbenchLayout, id: string, pane: Pane): WorkbenchLayout => {
  if (!state.panes[pane].tabs.includes(id)) return state;
  const next = removeTab(state.panes[pane], id);
  return {
    ...state,
    panes: { ...state.panes, [pane]: next },
  };
};

export const openResource = (
  state: WorkbenchLayout,
  id: string,
  pane: Pane,
  recordHistory = true,
  before?: string,
): WorkbenchLayout => {
  const current = state.panes[pane];
  let tabs = current.tabs;
  if (!tabs.includes(id)) {
    const index = before ? tabs.indexOf(before) : -1;
    tabs = index < 0 ? [...tabs, id] : [...tabs.slice(0, index), id, ...tabs.slice(index)];
  }
  let layout = state;
  for (const other of panes) {
    if (other !== pane) layout = closeResource(layout, id, other);
  }
  const next = {
    ...state,
    panes: { ...layout.panes, [pane]: { tabs, active: id } },
    visible: pane === "main" ? layout.visible : { ...layout.visible, [pane]: true },
  };
  if (pane !== "main" || !recordHistory || state.history[state.cursor] === id) return next;
  const history = [...state.history.slice(0, state.cursor + 1), id];
  return { ...next, history, cursor: history.length - 1 };
};

export const stepHistory = (state: WorkbenchLayout, step: number) => {
  const cursor = state.cursor + step;
  const id = state.history[cursor];
  return id ? { ...openResource(state, id, "main", false), cursor } : state;
};
