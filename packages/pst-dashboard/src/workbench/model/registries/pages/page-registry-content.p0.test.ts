import { describe, expect, test } from "bun:test";
import {
  activatePage,
  activePagePlacements,
  createRegistry,
  pageIdentity,
  registerPage,
} from "./page-registry-test-helpers";

describe("page content lifecycle", () => {
  test("resolves static and resource pages explicitly", () => {
    const registry = createRegistry();
    registerPage(registry, {
      id: "static",
      modeId: "project",
      view: {
        kind: "view",
        id: "list",
      },
    });
    registerPage(registry, {
      id: "bound",
      modeId: "project",
      parentId: "static",
      resource: {
        kinds: [
          {
            kind: "resource-kind",
            id: "ticket",
          },
        ],
      },
      view: {
        kind: "view",
        id: "detail",
      },
    });
    expect(() => activatePage(registry, { pageId: "static", resource: { type: "ticket", id: "one" } })).toThrow(
      /does not accept a resource/,
    );
    expect(() => activatePage(registry, { pageId: "bound" })).toThrow(/requires a resource/);
    activatePage(registry, { pageId: "static" });
    expect(activePagePlacements(registry)[0]?.identity.instanceKey).toBe("default");
    expect(activePagePlacements(registry)[0]?.value.identity).toEqual(pageIdentity("static", "default"));
    activatePage(registry, { pageId: "bound", resource: { type: "ticket", id: "one" } });
    expect(activePagePlacements(registry).map((candidate) => candidate.identity.instanceKey)).toEqual(["ticket:one"]);
    expect(registry.store.getState().reconciliation.activate[0]?.identity).toEqual(pageIdentity("bound", "ticket:one"));
    activatePage(registry, { pageId: "static" });
    expect(registry.store.getState().reconciliation.activate[0]?.identity).toEqual(pageIdentity("static", "default"));
  });
  test("replaces the resource of a page", () => {
    const registry = createRegistry();
    registerPage(registry, {
      id: "sessions",
      modeId: "sessions",
      resource: {
        kinds: [
          {
            kind: "resource-kind",
            id: "session",
          },
        ],
      },
      view: {
        kind: "view",
        id: "session",
      },
    });
    activatePage(registry, { pageId: "sessions", resource: { type: "session", id: "one" } });
    const first = activePagePlacements(registry)[0]!;
    expect(first.value.resource?.id).toBe("one");
    activatePage(registry, { pageId: "sessions", resource: { type: "session", id: "two" } });
    const next = activePagePlacements(registry);
    expect(next).toHaveLength(1);
    expect(next[0]?.value.resource?.id).toBe("two");
    expect(next[0]?.identity).not.toEqual(first.identity);
    expect(registry.store.getState().reconciliation.remove).toEqual([first]);
    expect(registry.store.getState().reconciliation.add).toEqual(next);
  });
  test("updates one existing resource instance when metadata or section changes", () => {
    const registry = createRegistry();
    registerPage(registry, {
      id: "ticket",
      modeId: "project",
      resource: {
        kinds: [
          {
            kind: "resource-kind",
            id: "ticket",
          },
        ],
      },
      view: {
        kind: "view",
        id: "detail",
      },
    });
    activatePage(registry, {
      pageId: "ticket",
      resource: { type: "ticket", id: "PS-326", metadata: { revision: 1 } },
    });
    activatePage(registry, {
      pageId: "ticket",
      resource: { type: "ticket", id: "PS-326", metadata: { revision: 2 } },
      section: { anchors: [{ id: "acceptance", heading: "Acceptance" }] },
    });
    const state = registry.store.getState();
    expect(activePagePlacements(registry)).toHaveLength(1);
    expect(state.reconciliation.add).toEqual([]);
    expect(state.reconciliation.remove).toEqual([]);
    expect(state.reconciliation.update).toHaveLength(1);
    expect(state.reconciliation.update[0]?.desired.value.resource?.metadata).toEqual({ revision: 2 });
    expect(state.reconciliation.update[0]?.desired.value.section?.anchors[0]?.id).toBe("acceptance");
  });
});
