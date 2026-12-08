import type { ChatMessage } from "@pstdio/ui-core/components";

export const paneLabels = { main: "Main", side: "Side", bottom: "Bottom" } as const;
export type Pane = keyof typeof paneLabels;
export type OptionalPane = Exclude<Pane, "main">;

const workspacePages = new Set(["home", "settings", "files", "workspace", "extensions"]);

export type ResourceKind = "note" | "session" | "activity" | "output";
export interface Resource {
  id: string;
  title: string;
  kind: ResourceKind;
  text?: string;
  messages?: ChatMessage[];
  draft?: string;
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
  { id: "new-session", title: "New session", kind: "session" },
  { id: "session", title: "Review session", kind: "session" },
  {
    id: "release-checks",
    title: "Release checks",
    kind: "session",
    messages: [
      { kind: "user", text: "Check the dashboard release against the handoff checklist." },
      { kind: "assistant", text: "I sent the remaining release questions to the review session." },
    ],
  },
  { id: "activity", title: "Review activity", kind: "activity" },
  { id: "output", title: "Output", kind: "output" },
];

interface Placement {
  tabs: string[];
  preview?: string;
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
    main: { tabs: [], active: "home" },
    side: { tabs: ["new-session"], active: "new-session", preview: "new-session" },
    bottom: { tabs: ["output"], active: "output" },
  },
  visible: { side: false, bottom: false },
  history: ["home"],
  cursor: 0,
};

export const panes = Object.keys(paneLabels) as Pane[];

export const closeResource = (state: WorkbenchLayout, id: string, pane: Pane): WorkbenchLayout => {
  const { tabs, active, preview } = state.panes[pane];
  const index = tabs.indexOf(id);
  if (index < 0 && active !== id) return state;
  const next = {
    tabs: tabs.filter((tab) => tab !== id),
    active: active === id ? (tabs[index + 1] ?? tabs[index - 1] ?? null) : active,
    preview: preview === id ? undefined : preview,
  };
  return { ...state, panes: { ...state.panes, [pane]: next } };
};

export const setTabPreview = (state: WorkbenchLayout, id: string, pane: Pane, preview: boolean) => {
  const tray = state.panes[pane];
  if (!tray.tabs.includes(id) || (tray.preview === id) === preview) return state;
  const kept = tray.tabs.filter((item) => item !== id && item !== tray.preview);
  const next = preview
    ? { active: id, tabs: [id, ...kept], preview: id }
    : { ...tray, tabs: [...kept, id], preview: undefined };
  return { ...state, panes: { ...state.panes, [pane]: next } };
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
  const opensTab = pane !== "main" || (tabs.length > 0 && !workspacePages.has(id));
  if (opensTab && !tabs.includes(id)) {
    let index = before ? tabs.indexOf(before) : -1;
    if (index === 0 && current.preview) index = 1;
    tabs = index < 0 ? [...tabs, id] : [...tabs.slice(0, index), id, ...tabs.slice(index)];
  }
  let layout = state;
  for (const other of panes) {
    if (other !== pane) layout = closeResource(layout, id, other);
  }
  const next = {
    ...state,
    panes: { ...layout.panes, [pane]: { ...current, tabs, active: id } },
    visible: pane === "main" ? layout.visible : { ...layout.visible, [pane]: true },
  };
  if (pane !== "main" || !recordHistory || state.history[state.cursor] === id) return next;
  const history = [...state.history.slice(0, state.cursor + 1), id];
  return { ...next, history, cursor: history.length - 1 };
};

export const openResourceAsMainTab = (state: WorkbenchLayout, id: string) => {
  const main = state.panes.main;
  if (main.tabs.length) return openResource(state, id, "main");
  const tabs = main.active && !workspacePages.has(main.active) && main.active !== id ? [main.active, id] : [id];
  return openResource({ ...state, panes: { ...state.panes, main: { ...main, tabs } } }, id, "main");
};

export const stepHistory = (state: WorkbenchLayout, step: number) => {
  const cursor = state.cursor + step;
  const id = state.history[cursor];
  return id ? { ...openResource(state, id, "main", false), cursor } : state;
};
