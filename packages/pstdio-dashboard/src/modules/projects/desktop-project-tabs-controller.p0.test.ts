import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getApiClient } from "@/lib/api";
import { getWriter, markInitialCollectionsSyncComplete } from "@/lib/sync/collections";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { setDashboardExtensionsRegisteredProject } from "@/shared/extensions/extension-readiness";
import { createWorkbench, type WorkbenchCore } from "@/workbench/public/index";
import { registerWorkspaceProviderViews, workspacePages } from "@/workspaces-provider.test-support";
import { openProjectTabSettings } from "./components/desktop-project-tabs";
import { getLocalProjectDeletion } from "./data/local-project-deletion";
import { DesktopProjectTabsController } from "./desktop-project-tabs-controller";
import { connectDesktopResourceLinks } from "./desktop-resource-links";
import { createProjectsModule } from "./module";

const disposals: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
  getWriter("projects")?.truncateAndWrite([]);
  getWriter("workspaces")?.truncateAndWrite([]);
});

const writeProjects = (ids: string[]) => {
  getWriter("projects")?.truncateAndWrite(ids.map((id) => ({ id, name: id })));
  getWriter("workspaces")?.truncateAndWrite(
    ids.map((id) => ({ id: `${id}-workspace`, project_id: id, is_default: true, root_path: `/projects/${id}` })),
  );
};

const setup = (input: {
  projects?: string[];
  openIds?: string[];
  selected?: string;
  persist?: (state: { projectIds: string[] }) => Promise<void>;
  beforeCreate?: (projectId: string | undefined) => void;
  onWorkbenchError?: (projectId: string | undefined, error: unknown) => void;
}) => {
  const writes: string[][] = [];
  const disposed: WorkbenchCore[] = [];
  let selection: string | undefined;
  const tabs = new DesktopProjectTabsController(
    input.openIds ?? [],
    input.persist ??
      (async (state) => {
        writes.push(state.projectIds);
      }),
  );
  writeProjects(input.projects ?? ["first", "second"]);
  markInitialCollectionsSyncComplete();
  tabs.start({
    projectId: input.selected,
    onWorkbenchError: input.onWorkbenchError,
    persistence: {
      getSelectedProjectId: () => selection,
      setSelectedProjectId: (id) => {
        selection = id;
      },
    },
    createWorkbench: (projectId, active, projectTabs) => {
      input.beforeCreate?.(projectId);
      const workbench = createWorkbench({ active });
      const dispose = workbench.dispose;
      workbench.dispose = () => {
        disposed.push(workbench);
        return dispose();
      };
      workbench.registerModule(createProjectsModule({ projectTabs, initialProjectId: projectId }));
      return workbench;
    },
  });
  const connection = tabs.connect();
  disposals.push(() => {
    connection.dispose();
    tabs.dispose();
  });
  // The dashboard disposes released workbenches after React stops rendering them.
  const render = () => tabs.disposeReleased();
  const workbenchOf = (projectId: string | undefined) =>
    tabs.getState().workbenches.find((entry) => entry.projectId === projectId)?.workbench;
  return { tabs, writes, disposed, render, workbenchOf, selection: () => selection };
};

test("keeps each visited tab's workbench loaded and shows it again without recreating it", () => {
  const { tabs, disposed, render, workbenchOf, selection } = setup({});
  const picker = tabs.getActiveWorkbench();
  tabs.select("first");
  render();
  const first = workbenchOf("first")!;
  expect(disposed).toEqual([picker!]);
  tabs.select("second");
  const second = workbenchOf("second")!;
  tabs.select("first");
  render();

  expect(tabs.getActiveWorkbench()).toBe(first);
  expect(first.activation.isActive()).toBe(true);
  expect(second.activation.isActive()).toBe(false);
  expect(getDashboardSelectedProjectId(first)).toBe("first");
  expect(getDashboardSelectedProjectId(second)).toBe("second");
  expect(tabs.getProjectIds()).toEqual(["first", "second"]);
  expect(disposed).toEqual([picker!]);
  expect(selection()).toBe("first");
});

test("selecting a project inside a workbench shows that project's tab and leaves the workbench bound", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first" });
  const first = workbenchOf("first")!;
  await first.commands.executeCommand(dashboardCommandIds.selectProject, { project: { id: "second", name: "second" } });

  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("second"));
  expect(getDashboardSelectedProjectId(first)).toBe("first");
  expect(first.activation.isActive()).toBe(false);
});

test("closes a project tab only after the new window is ready", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first", openIds: ["first", "second"] });
  const destination = Promise.withResolvers<void>();
  const moving = tabs.moveToWindow("first", () => destination.promise);
  expect(tabs.getProjectIds()).toEqual(["first", "second"]);
  destination.resolve();
  await moving;
  expect(tabs.getProjectIds()).toEqual(["second"]);
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("second"));
});

test("a completed move leaves a reopened project tab in its source window", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first", openIds: ["first", "second"] });
  const original = workbenchOf("first");
  const destination = Promise.withResolvers<void>();
  const moving = tabs.moveToWindow("first", () => destination.promise);
  tabs.close("first");
  tabs.select("first");
  const reopened = workbenchOf("first");
  expect(reopened).toBeDefined();
  expect(reopened).not.toBe(original);

  destination.resolve();
  await moving;

  expect(tabs.getProjectIds()).toEqual(["second", "first"]);
  expect(tabs.getActiveWorkbench()).toBe(reopened);
});

test("keeps the original project and workbench if opening its new window fails", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first", openIds: ["first", "second"] });
  const first = workbenchOf("first");
  await expect(
    tabs.moveToWindow("first", async () => {
      throw new Error("Window failed");
    }),
  ).rejects.toThrow("Window failed");
  expect(tabs.getProjectIds()).toEqual(["first", "second"]);
  expect(tabs.getActiveWorkbench()).toBe(first);
});

test("a workbench that fails during creation can be retried while the other project stays loaded", () => {
  let fail = true;
  const failure = new Error("could not create second workbench");
  const reported: unknown[] = [];
  const { tabs, disposed, render, workbenchOf } = setup({
    selected: "first",
    beforeCreate: (id) => {
      if (id === "second" && fail) throw failure;
    },
    onWorkbenchError: (id, error) => reported.push({ id, error }),
  });
  const first = workbenchOf("first");
  tabs.select("second");
  const failed = tabs.getState().active!;
  expect(failed.projectId).toBe("second");
  expect(tabs.getActiveWorkbench()).toBeUndefined();
  expect(reported).toEqual([{ id: "second", error: failure }]);

  tabs.select("first");
  fail = false;
  tabs.retry(failed);
  expect(tabs.getActiveWorkbench()).toBe(first);
  tabs.select("second");
  tabs.retry(failed);
  render();
  expect(tabs.getActiveWorkbench()?.activation.isActive()).toBe(true);
  expect(tabs.getState().active?.key).not.toBe(failed.key);
  expect(workbenchOf("first")).toBe(first);
  expect(disposed).toEqual([]);
});

test("a replaced workbench cannot switch away from the retried tab while it is being released", async () => {
  const { tabs, disposed, render, workbenchOf } = setup({ selected: "first" });
  const original = tabs.getState().active!;
  const retired = workbenchOf("first")!;
  tabs.retry(original);
  const replacement = workbenchOf("first")!;
  expect(replacement).not.toBe(retired);

  await retired.commands.executeCommand(dashboardCommandIds.selectProject, {
    project: { id: "second", name: "second" },
  });
  expect(tabs.getActiveWorkbench()).toBe(replacement);
  render();
  expect(disposed).toEqual([retired]);
});

test("closing a tab releases only its workbench and shows the next tab", () => {
  const { tabs, disposed, render, workbenchOf } = setup({ projects: ["first", "second", "third"], selected: "first" });
  tabs.select("second");
  tabs.select("third");
  const first = workbenchOf("first")!;
  const second = workbenchOf("second")!;

  tabs.close("first");
  render();
  expect(disposed).toEqual([first]);
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("third"));

  tabs.close("third");
  render();
  expect(tabs.getActiveWorkbench()).toBe(second);
  expect(tabs.getProjectIds()).toEqual(["second"]);
});

test("closing the last tab shows project selection and keeps it when project data changes", () => {
  const { tabs, render, workbenchOf } = setup({ projects: ["first"], selected: "first" });
  tabs.close("first");
  render();
  getWriter("projects")?.upsert({ id: "first", name: "Renamed project" });

  expect(tabs.getState().workbenches).toHaveLength(1);
  expect(workbenchOf(undefined)).toBe(tabs.getActiveWorkbench());
  expect(getDashboardSelectedProjectId(tabs.getActiveWorkbench()!)).toBeUndefined();
  expect(tabs.getProjectIds()).toEqual([]);
});

test("reordering saves the new tab order without changing the visible project", () => {
  const { tabs, writes, workbenchOf } = setup({
    projects: ["first", "second", "third"],
    openIds: ["first", "second", "third"],
    selected: "second",
  });
  tabs.reorder("first", "third");
  expect(tabs.getProjectIds()).toEqual(["second", "third", "first"]);
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("second"));
  expect(writes.at(-1)).toEqual(["second", "third", "first"]);
});

test("removes deleted projects' tabs and workbenches and falls back to the next tab", () => {
  const { tabs, disposed, render, workbenchOf } = setup({
    projects: ["first", "second", "third"],
    openIds: ["second", "deleted", "first", "third"],
    selected: "second",
  });
  expect(tabs.getProjectIds()).toEqual(["second", "first", "third"]);
  tabs.select("third");
  tabs.select("second");
  const second = workbenchOf("second")!;
  const third = workbenchOf("third")!;

  writeProjects(["first"]);
  render();
  expect(tabs.getProjectIds()).toEqual(["first"]);
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("first"));
  expect(disposed).toEqual(expect.arrayContaining([second, third]));
});

test("reports a failed tab write and clears the error after the next saved change", async () => {
  const home = mkdtempSync(join(tmpdir(), "project-tabs-persistence-"));
  disposals.push(() => rmSync(home, { recursive: true, force: true }));
  const blockedDirectory = join(home, "app-data");
  writeFileSync(blockedDirectory, "blocks the application data directory");
  const path = join(blockedDirectory, "project-tabs.json");
  let save: Promise<void> = Promise.resolve();
  const { tabs } = setup({
    projects: ["first"],
    persist: (state) => {
      save = Bun.write(path, JSON.stringify(state)).then(() => {});
      return save;
    },
  });

  tabs.select("first");
  await expect(save).rejects.toThrow();
  expect(tabs.getProjectIds()).toEqual(["first"]);
  expect(tabs.getActiveWorkbench()?.notifications.listNotifications()).toMatchObject([{ level: "error" }]);

  rmSync(blockedDirectory);
  tabs.close("first");
  await save;
  expect(await Bun.file(path).json()).toEqual({ projectIds: [] });
  for (const entry of tabs.getState().workbenches)
    expect(entry.workbench?.notifications.listNotifications()).toEqual([]);
});

test("a project created in this window opens in its tab once its row syncs", () => {
  const { tabs, workbenchOf } = setup({ selected: "first" });
  tabs.select("created");
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("first"));

  writeProjects(["first", "second", "created"]);
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("created"));
  expect(tabs.getProjectIds()).toEqual(["first", "created"]);
});

test("a background workbench cannot change the visible tab", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first" });
  tabs.select("second");
  const first = workbenchOf("first")!;
  await first.commands.executeCommand(dashboardCommandIds.clearSelectedProject);
  await first.commands.executeCommand(dashboardCommandIds.selectProject, { project: { id: "first", name: "first" } });

  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("second"));
});

test("a project tab's settings action opens settings in that project's retained workbench", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first" });
  const first = workbenchOf("first")!;
  tabs.select("second");
  const second = workbenchOf("second")!;
  const opened: string[] = [];
  for (const [id, workbench] of [
    ["first", first],
    ["second", second],
  ] as const) {
    workbench.settings.registerPanel({ id, title: id, kind: "schema", scope: "project", preferences: [] });
    workbench.commands.registerCommand<{ panelId: string }, void>(
      { id: "workbench.settings.open", label: "Open settings" },
      {
        execute: (input) => {
          opened.push(`${id}:${input.panelId}`);
        },
      },
    );
  }
  tabs.select("first");
  await openProjectTabSettings(tabs, "second");
  expect(tabs.getActiveWorkbench()).toBe(second);
  expect(opened).toEqual(["second:second"]);
  expect(getDashboardSelectedProjectId(first)).toBe("first");
});

test("desktop resource links select only available projects and yield to newer tab selections", async () => {
  const { tabs, workbenchOf } = setup({ selected: "first" });
  let projectId = "missing";
  let notify: (() => void) | undefined;
  const disconnect = connectDesktopResourceLinks(
    {
      onResourceLink(listener: () => void) {
        notify = listener;
        return () => {
          notify = undefined;
        };
      },
      takeResourceLink: async () => ({ projectId, extensionId: "pstdio.planner", type: "ticket", id: "ticket" }),
    },
    tabs,
  );
  await Promise.resolve();
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("first"));
  expect(tabs.getProjectIds()).not.toContain("missing");

  projectId = "second";
  const hidden = spyOn(getLocalProjectDeletion(), "hidden").mockImplementation((id) => id === projectId);
  try {
    notify!();
    await Promise.resolve();
    expect(tabs.getActiveWorkbench()).toBe(workbenchOf("first"));
    expect(tabs.getProjectIds()).not.toContain("second");
  } finally {
    hidden.mockRestore();
  }

  notify!();
  await Promise.resolve();
  const second = workbenchOf("second")!;
  expect(tabs.getActiveWorkbench()).toBe(second);
  const notices: string[] = [];
  const subscription = second.notifications.subscribe((event) => notices.push(event.type));
  tabs.select("first");
  setDashboardExtensionsRegisteredProject(second, projectId);
  await Promise.resolve();
  expect(tabs.getActiveWorkbench()).toBe(workbenchOf("first"));
  expect(notices).toEqual([]);
  subscription.dispose();
  disconnect!();
  expect(notify).toBeUndefined();
});

test("a newer page wins while a link waits for project tools, and registered tools handle the next link", async () => {
  const { tabs } = setup({ selected: "first" });
  const first = tabs.getActiveWorkbench()!;
  first.pageLocations.setProject("first");
  registerWorkspaceProviderViews(first);
  first.modes.registerMode({ id: "project", activate: () => undefined });
  const resource = { projectId: "first", extensionId: "pstdio", type: "workspace", id: "linked" };
  const lookup = spyOn(getApiClient().projects, "resolveResourceOpenings").mockResolvedValue([]);
  let notify: (() => void) | undefined;
  const disconnect = connectDesktopResourceLinks(
    {
      onResourceLink(listener: () => void) {
        notify = listener;
        return () => {
          notify = undefined;
        };
      },
      takeResourceLink: async () => resource,
    },
    tabs,
  );
  try {
    await Promise.resolve();
    expect(first.pageLocations.navigate({ kind: "page", page: workspacePages.list }).ok).toBe(true);
    setDashboardExtensionsRegisteredProject(first, "first");
    await Promise.resolve();
    expect(lookup).not.toHaveBeenCalled();
    notify!();
    await Promise.resolve();
    await Promise.resolve();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup.mock.calls[0]?.[1]).toEqual([resource]);
  } finally {
    disconnect!();
    lookup.mockRestore();
  }
});

test("opening an external link preserves a project creation draft and yields to a Main tab click", async () => {
  const { tabs } = setup({ selected: "first" });
  const first = tabs.getActiveWorkbench()!;
  first.layout.registerPanel({ id: "first.tab", title: "First", region: "main", rendererId: "first.renderer" });
  first.layout.registerPanel({ id: "second.tab", title: "Second", region: "main", rendererId: "second.renderer" });
  const tab = first.layout.openPanel("first.tab", { pinned: true });
  first.layout.openPanel("second.tab", { pinned: true });
  const draft = first.overlays.openOverlay(dashboardWidgetIds.createProject, { title: "Create project" });
  setDashboardExtensionsRegisteredProject(first, "first");
  const pending = Promise.withResolvers<[]>();
  const lookup = spyOn(getApiClient().projects, "resolveResourceOpenings").mockReturnValue(pending.promise);
  const disconnect = connectDesktopResourceLinks(
    {
      onResourceLink: () => () => {},
      takeResourceLink: async () => ({ projectId: "first", extensionId: "pstdio", type: "workspace", id: "linked" }),
    },
    tabs,
  );
  try {
    await Promise.resolve();
    await Promise.resolve();
    const signal = lookup.mock.calls[0]?.[2]?.signal;
    expect(signal?.aborted).toBe(false);
    first.layout.activatePanel(tab.instanceId);
    expect(signal?.aborted).toBe(true);
    expect(first.layout.getLayout().regions.overlay.widgets.some((entry) => entry.widgetId === draft)).toBe(true);
  } finally {
    pending.resolve([]);
    disconnect!();
    lookup.mockRestore();
  }
});

test("the project picker keeps an unfinished creation form until the user closes it", async () => {
  const { tabs } = setup({});
  const picker = tabs.getActiveWorkbench()!;
  const draft = picker.overlays.openOverlay(dashboardWidgetIds.createProject, { title: "Create project" });
  const disconnect = connectDesktopResourceLinks(
    {
      onResourceLink: () => () => {},
      takeResourceLink: async () => ({ projectId: "first", extensionId: "pstdio", type: "workspace", id: "linked" }),
    },
    tabs,
  );
  try {
    await Promise.resolve();
    expect(tabs.getActiveWorkbench() === picker).toBe(true);
    picker.overlays.closeOverlay(draft);
    await Promise.resolve();
    expect(tabs.getState().active?.projectId).toBe("first");
  } finally {
    disconnect!();
  }
});
