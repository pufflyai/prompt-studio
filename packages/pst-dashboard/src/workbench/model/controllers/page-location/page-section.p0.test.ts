import { expect, test } from "bun:test";
import type { PageRef } from "@pstdio/sdk/extensions";
import { createWorkbench } from "../../workbench-core";
import { createMemoryWorkbenchPageLocationBrowser } from "./page-location-memory";

const ref = (id: string): PageRef => ({ extensionId: "acme.shop", kind: "page", id });

const start = () => {
  const browser = createMemoryWorkbenchPageLocationBrowser();
  const workbench = createWorkbench({ defaultPage: ref("home"), pageLocationBrowser: browser });
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  for (const id of ["home", "cloud"]) {
    workbench.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
    workbench.pages.registerPage({
      id,
      ref: ref(id),
      title: id,
      path: id,
      modeId: "project",
      view: { kind: "view", id },
    });
  }
  workbench.pageLocations.boot("p1");
  const section = () => workbench.pages.store.getState().location?.tab;
  const query = () => new URL(browser.current().url, "http://app").searchParams.get("tab");
  return { workbench, browser, section, query };
};

test("the address names the selected section, and the default section leaves it out", () => {
  const { workbench, section, query } = start();
  workbench.pageLocations.navigate({ kind: "page", page: ref("cloud"), tab: "logs" });
  expect([section(), query()]).toEqual(["logs", "logs"]);
  workbench.pageLocations.selectTab("usage");
  expect([section(), query()]).toEqual(["usage", "usage"]);
  workbench.pageLocations.selectTab(undefined);
  expect([section(), query()]).toEqual([undefined, null]);
});

test("a link opens the section it names", () => {
  const first = start();
  first.workbench.pageLocations.navigate({ kind: "page", page: ref("cloud"), tab: "logs" });
  const second = start();
  second.browser.replace({ url: first.browser.current().url });
  second.workbench.pageLocations.boot("p1");
  expect(second.section()).toBe("logs");
});

test("Back leaves the page instead of stepping through its sections", () => {
  const { workbench, section } = start();
  workbench.pageLocations.navigate({ kind: "page", page: ref("cloud") });
  workbench.pageLocations.selectTab("logs");
  workbench.pageLocations.selectTab("usage");
  workbench.pageLocations.goBack();
  expect(workbench.pages.store.getState().location?.page.id).toBe("home");
  workbench.pageLocations.goForward();
  expect(section()).toBe("usage");
});

test("naming a section of the open page keeps its resource, and other pages do not inherit it", () => {
  const { workbench, section } = start();
  workbench.pages.registerPage({
    id: "order",
    ref: ref("order"),
    path: "order",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [{ kind: "resource-kind", id: "order" }] },
    view: { kind: "view", id: "home" },
  });
  const shown = () => workbench.pages.store.getState().location?.resource?.id;
  workbench.pageLocations.navigate({ kind: "page", page: ref("order"), resource: { type: "order", id: "42" } });
  workbench.pageLocations.navigate({ kind: "page", page: ref("order"), tab: "notes" });
  expect([shown(), section()]).toEqual(["42", "notes"]);
  workbench.pageLocations.navigate({ kind: "page", page: ref("cloud"), tab: "logs" });
  expect(shown()).toBeUndefined();
  expect(workbench.pageLocations.navigate({ kind: "page", page: ref("order"), tab: "notes" }).ok).toBe(false);
});

test("naming a section of the open page keeps its parameters, and another resource starts with the defaults", () => {
  const { workbench } = start();
  workbench.pages.registerPage({
    id: "order",
    ref: ref("order"),
    path: "order",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [{ kind: "resource-kind", id: "order" }] },
    params: { filter: { type: "string", default: "all" } },
    view: { kind: "view", id: "home" },
  });
  const order = (id: string) => ({ type: "order", id });
  const filter = () => workbench.pages.store.getState().location?.params?.filter ?? "all";
  const page = ref("order");
  workbench.pageLocations.navigate({ kind: "page", page, resource: order("42"), params: { filter: "mine" } });
  workbench.pageLocations.navigate({ kind: "page", page, tab: "notes" });
  expect(filter()).toBe("mine");
  workbench.pageLocations.navigate({ kind: "page", page, resource: order("42"), tab: "history" });
  expect(filter()).toBe("mine");
  workbench.pageLocations.navigate({ kind: "page", page, resource: order("43"), tab: "notes" });
  expect(filter()).toBe("all");
});
