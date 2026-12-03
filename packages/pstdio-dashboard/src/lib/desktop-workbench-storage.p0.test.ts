import { describe, expect, test } from "bun:test";
import {
  createDesktopWorkbenchStorage,
  type DesktopWorkbenchStorageBridge,
  scopeDesktopWorkbenchStorage,
} from "./desktop-workbench-storage";

const createBridge = (values: Record<string, string> = {}) => {
  const changes: Array<[string, string | null]> = [];
  const bridge: DesktopWorkbenchStorageBridge = {
    getWorkbenchState: async () => ({ values }),
    setWorkbenchItem: async (key, value) => {
      changes.push([key, value]);
    },
  };
  return { bridge, changes };
};

describe("createDesktopWorkbenchStorage", () => {
  test("hydrates saved workbench values and forwards every later change", async () => {
    const { bridge, changes } = createBridge({ "dashboard-wb2:selected-project:global": "project-one" });
    const storage = await createDesktopWorkbenchStorage(bridge);

    expect(storage?.getItem("dashboard-wb2:selected-project:global")).toBe("project-one");
    storage?.setItem("dashboard-wb2:layout:project/project-one", '{"version":5}');
    storage?.setItem("pstdio/ui/kanban-renderer/tickets", '{"state":{}}');
    storage?.removeItem?.("dashboard-wb2:selected-project:global");

    expect(storage?.getItem("dashboard-wb2:layout:project/project-one")).toBe('{"version":5}');
    expect(storage?.getItem("dashboard-wb2:selected-project:global")).toBeNull();
    expect(changes).toEqual([
      ["dashboard-wb2:layout:project/project-one", '{"version":5}'],
      ["pstdio/ui/kanban-renderer/tickets", '{"state":{}}'],
      ["dashboard-wb2:selected-project:global", null],
    ]);
  });

  test("leaves browser persistence unchanged outside desktop", async () => {
    expect(await createDesktopWorkbenchStorage(undefined)).toBeUndefined();
  });

  test("sends unsent chat drafts to Electron so they survive a restart", async () => {
    const { bridge, changes } = createBridge();
    const storage = await createDesktopWorkbenchStorage(bridge);

    storage?.setItem("pstdio-workbench:chat-draft:session-one", '{"text":"half-written"}');

    expect(changes).toEqual([["pstdio-workbench:chat-draft:session-one", '{"text":"half-written"}']]);
  });

  test("keeps a second window's layout and project selection independent", async () => {
    const projectKey = "dashboard-wb2:selected-project:global";
    const layoutKey = "dashboard-wb2:layout:project/one";
    const preferencesKey = "dashboard-wb2:preferences:global";
    const { bridge, changes } = createBridge({ [projectKey]: "one", [layoutKey]: "first-layout" });
    const primary = (await createDesktopWorkbenchStorage(bridge))!;
    const session = new Map<string, string>();
    const secondary = scopeDesktopWorkbenchStorage(primary, {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    });

    secondary.setItem(projectKey, "two");
    secondary.setItem(layoutKey, "other-layout");
    secondary.setItem(preferencesKey, "updated-preferences");

    expect(primary.getItem(projectKey)).toBe("one");
    expect(primary.getItem(layoutKey)).toBe("first-layout");
    expect(secondary.getItem(projectKey)).toBe("two");
    expect(secondary.getItem(layoutKey)).toBe("other-layout");
    expect(changes).toEqual([[preferencesKey, "updated-preferences"]]);
  });
});
