import { describe, expect, test } from "bun:test";
import {
  createWorkbenchPanelMenuStateController,
  type PersistedWorkbenchPanelMenuState,
} from "./panel-menu-state-controller";

describe("createWorkbenchPanelMenuStateController", () => {
  test("selects one owner's menu atomically without closing another owner", () => {
    const panels = createWorkbenchPanelMenuStateController();
    panels.setOpen("other-owner", true);
    const changes: unknown[] = [];
    const subscription = panels.onDidChange((state) => changes.push(state));
    panels.setSelection(["files", "properties"], "properties");
    expect(panels.isOpen("files")).toBe(false);
    expect(panels.isOpen("properties")).toBe(true);
    expect(panels.isOpen("other-owner")).toBe(true);
    expect(changes).toHaveLength(1);
    subscription.dispose();
  });
  test("keeps unseen menus closed until explicitly opened", () => {
    const panels = createWorkbenchPanelMenuStateController();

    expect(panels.isOpen("files")).toBe(false);
    expect(panels.isOpen("main-right-menu")).toBe(false);
    expect(panels.store.getState()).toEqual({ openByMenuId: {} });
  });

  test("setOpen tracks state and ignores no-op writes", () => {
    const panels = createWorkbenchPanelMenuStateController();
    const events: boolean[] = [];

    const unsubscribe = panels.store.subscribeSelector(
      (state) => state.openByMenuId.files,
      (value) => events.push(value ?? false),
    );

    panels.setOpen("files", true);
    panels.setOpen("files", false);
    panels.setOpen("files", false);
    panels.setOpen("files", true);

    expect(panels.isOpen("files")).toBe(true);
    expect(events).toEqual([true, false, true]);

    unsubscribe();
  });

  test("toggle flips state", () => {
    const panels = createWorkbenchPanelMenuStateController();

    panels.toggle("details");
    expect(panels.isOpen("details")).toBe(true);

    panels.toggle("details");
    expect(panels.isOpen("details")).toBe(false);
  });

  test("hydrates from persistence and writes back through the adapter", () => {
    const stored: PersistedWorkbenchPanelMenuState[] = [{ openByMenuId: { files: false, "main-right-menu": false } }];
    const persistence = {
      getMenuStates: () => stored.at(-1),
      setMenuStates: (next: PersistedWorkbenchPanelMenuState) => {
        stored.push(next);
      },
    };

    const panels = createWorkbenchPanelMenuStateController({ persistence });

    expect(panels.isOpen("files")).toBe(false);
    expect(panels.isOpen("main-right-menu")).toBe(false);

    panels.setOpen("files", true);

    expect(stored.at(-1)?.openByMenuId).toEqual({ files: true, "main-right-menu": false });
  });

  test("persists independent open state per project scope", () => {
    const stored = new Map<string, PersistedWorkbenchPanelMenuState>();
    const panels = createWorkbenchPanelMenuStateController({
      persistence: {
        getMenuStates: (scope) => stored.get(scope ?? "global"),
        setMenuStates: (state, scope) => stored.set(scope ?? "global", state),
      },
    });

    panels.setPersistenceScope("project:one");
    panels.setOpen("main-right-menu", true);
    panels.setPersistenceScope("project:two");
    expect(panels.isOpen("main-right-menu")).toBe(false);

    panels.setOpen("main-right-menu", false);
    panels.setPersistenceScope("project:one");
    expect(panels.isOpen("main-right-menu")).toBe(true);
    expect(panels.getPersistenceScope()).toBe("project:one");
  });

  test("onDidChange fires for any state mutation", () => {
    const panels = createWorkbenchPanelMenuStateController();
    const events: string[] = [];

    const disposable = panels.onDidChange((state) => {
      events.push(JSON.stringify(state.openByMenuId));
    });

    panels.setOpen("files", true);
    panels.setOpen("details", true);

    expect(events).toEqual([JSON.stringify({ files: true }), JSON.stringify({ files: true, details: true })]);

    disposable.dispose();
    panels.setOpen("files", false);
    expect(events).toHaveLength(2);
  });
});
