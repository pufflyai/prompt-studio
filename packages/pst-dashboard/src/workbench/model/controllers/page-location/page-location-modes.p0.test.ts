import { expect, test } from "bun:test";
import type { PageRef } from "@pstdio/sdk/extensions";
import { createWorkbench } from "../../workbench-core";
import {
  createMemoryWorkbenchPageLocationBrowser,
  createMemoryWorkbenchPageLocationPersistence,
} from "./page-location-memory";
import type { WorkbenchPageLocationBrowser, WorkbenchPageLocationPersistence } from "./page-location-types";

const ref = (id: string) => ({ kind: "page", extensionId: "example", id }) satisfies PageRef;

interface AppFixtureInput {
  browser?: WorkbenchPageLocationBrowser;
  persistence?: WorkbenchPageLocationPersistence;
  defaultPage?: PageRef;
  url?: string;
}

// Paint and Player are apps: each has its own mode and hides the project Sidenav.
const appFixture = (input: AppFixtureInput = {}) => {
  const browser = input.browser ?? createMemoryWorkbenchPageLocationBrowser();
  const persistence = input.persistence ?? createMemoryWorkbenchPageLocationPersistence();
  if (input.url) browser.replace({ url: input.url });
  const core = createWorkbench({
    defaultPage: input.defaultPage,
    pageLocationBrowser: browser,
    pageLocationPersistence: persistence,
  });
  core.modes.registerMode({ id: "project", activate() {} });
  for (const id of ["example.paint", "example.player"])
    core.modes.registerMode({ id, chrome: { sidenav: false }, activate() {} });
  const pages = {
    home: "project",
    tickets: "project",
    notes: "project",
    paint: "example.paint",
    player: "example.player",
  };
  for (const [id, modeId] of Object.entries(pages))
    core.pages.registerPage({ id, ref: ref(id), path: id, modeId, main: { kind: "panels" }, slots: [] });
  // Notes opens a Sidenav level of its own and still belongs to the project mode.
  core.navigationTrees.registerContribution({
    id: "notes",
    owner: ref("notes"),
    sourceExtensionId: "example",
    declarationIndex: 0,
    getSections: () => [],
  });
  core.pageLocations.setProject("p1");
  core.modes.setActiveMode("project");
  core.pageLocations.boot("p1");
  return {
    core,
    browser,
    persistence,
    open: (id: string) => core.pageLocations.navigate({ kind: "page", page: ref(id) }),
    leave: () => core.commands.executeCommand("workbench.mode.leave"),
    at: () => [core.modes.getActiveModeId(), core.pages.store.getState().location?.page.id],
  };
};
const paintUrl = "/projects/p1/extensions/example/paint";

for (const defaultPage of [undefined, ref("home")]) {
  const start = ["project", defaultPage?.id];
  const suffix = defaultPage ? "with a default page" : "without a default page";

  test(`Back and Forward restore the project root and each app's mode ${suffix}`, () => {
    const app = appFixture({ defaultPage });
    expect(app.at()).toEqual(start);
    app.open("paint");
    app.open("player");
    app.core.pageLocations.goBack();
    expect(app.at()).toEqual(["example.paint", "paint"]);
    app.core.pageLocations.goBack();
    expect(app.at()).toEqual(start);
    app.core.pageLocations.goForward();
    expect(app.at()).toEqual(["example.paint", "paint"]);
    app.core.pageLocations.goForward();
    expect(app.at()).toEqual(["example.player", "player"]);
  });

  test(`opening the default page from an app returns to the project mode ${suffix}`, async () => {
    const app = appFixture({ defaultPage, url: paintUrl });
    expect(app.at()).toEqual(["example.paint", "paint"]);
    await app.core.commands.executeCommand("workbench.page.openDefault");
    expect(app.at()).toEqual(start);
    app.core.pageLocations.goBack();
    expect(app.at()).toEqual(["example.paint", "paint"]);
    app.core.pageLocations.goForward();
    expect(app.at()).toEqual(start);
  });

  test(`an app opened by its URL leaves to the project ${suffix}`, async () => {
    const left = appFixture({ defaultPage, url: paintUrl });
    await left.leave();
    expect(left.at()).toEqual(start);
    const named = appFixture({ defaultPage, url: paintUrl });
    named.core.pageLocations.navigateToProject();
    expect(named.at()).toEqual(start);
  });

  test(`leaving an app returns to the project root it was opened from ${suffix}`, async () => {
    const app = appFixture({ defaultPage });
    app.open("tickets");
    app.core.pageLocations.goBack();
    app.open("paint");
    await app.leave();
    expect(app.at()).toEqual(start);
  });
}

test("a project that starts in an app still has a way out to its own navigation", () => {
  const app = appFixture({ defaultPage: ref("paint") });
  app.open("player");
  app.core.pageLocations.navigateToProject();
  expect(app.at()).toEqual(["project", undefined]);
});

test("the project and an app's back arrow return to the last project page, including one with its own Sidenav level", async () => {
  for (const id of ["tickets", "notes"]) {
    const app = appFixture({ defaultPage: ref("home") });
    app.open(id);
    app.open("paint");
    app.core.pageLocations.navigateToProject();
    expect(app.at()).toEqual(["project", id]);
    app.open("paint");
    await app.leave();
    expect(app.at()).toEqual(["project", id]);
  }
});

test("opening the project shows its navigation root and keeps the page already open in project mode", () => {
  const app = appFixture();
  app.open("notes");
  const entry = app.browser.current();
  app.core.pageLocations.navigateToProject();
  expect(app.at()).toEqual(["project", "notes"]);
  expect(app.core.pages.store.getState().navigationLocation).toBeNull();
  expect(app.browser.current()).toBe(entry);
  app.open("paint");
  app.core.pageLocations.navigateToProject();
  expect(app.core.pages.store.getState().navigationLocation).toBeNull();
});

test("back arrows retrace the apps the user came through instead of alternating between two", async () => {
  const app = appFixture();
  app.open("tickets");
  app.open("paint");
  app.open("player");
  await app.leave();
  expect(app.at()).toEqual(["example.paint", "paint"]);
  await app.leave();
  expect(app.at()).toEqual(["project", "tickets"]);
});

test("the header arrow and an app's own arrow lead out together instead of alternating between two apps", async () => {
  const app = appFixture();
  app.open("tickets");
  app.open("paint");
  app.open("player");
  await app.leave();
  expect(app.at()).toEqual(["example.paint", "paint"]);
  app.core.pageLocations.goBack();
  expect(app.at()).toEqual(["project", "tickets"]);
  app.core.pageLocations.goForward();
  expect(app.at()).toEqual(["example.paint", "paint"]);
});

test("an app's back arrow skips the pages visited inside the app", async () => {
  const app = appFixture();
  app.core.pages.registerPage({
    id: "easel",
    ref: ref("easel"),
    path: "easel",
    modeId: "example.paint",
    main: { kind: "panels" },
    slots: [],
  });
  app.open("player");
  app.open("paint");
  app.open("easel");
  await app.leave();
  expect(app.at()).toEqual(["example.player", "player"]);
  app.core.pageLocations.goBack();
  expect(app.at()).toEqual(["project", undefined]);
});

test("Back to an app restores where that visit came from", async () => {
  const app = appFixture();
  app.open("tickets");
  app.open("paint");
  app.open("player");
  app.open("paint");
  app.core.pageLocations.goBack();
  expect(app.at()).toEqual(["example.player", "player"]);
  await app.leave();
  expect(app.at()).toEqual(["example.paint", "paint"]);
});

test("a reload keeps the way out of an app", async () => {
  const first = appFixture();
  first.open("tickets");
  first.open("paint");
  first.open("player");
  const reload = () => appFixture({ browser: first.browser, persistence: first.persistence });
  const left = reload();
  expect(left.at()).toEqual(["example.player", "player"]);
  await left.leave();
  expect(left.at()).toEqual(["example.paint", "paint"]);
  await reload().leave();
  const named = appFixture({ persistence: first.persistence, url: paintUrl });
  named.core.pageLocations.navigateToProject();
  expect(named.at()).toEqual(["project", "tickets"]);
});

test("a reload of the project root stays there instead of reopening the app before it", () => {
  const first = appFixture();
  first.open("paint");
  first.core.pageLocations.goBack();
  expect(first.at()).toEqual(["project", undefined]);
  expect(appFixture({ browser: first.browser, persistence: first.persistence }).at()).toEqual(["project", undefined]);
});

for (const defaultPage of [undefined, ref("home")])
  test(`Back before the project loads opens the project root, not the app a new visit would reopen, ${defaultPage ? "with" : "without"} a default page`, () => {
    const first = appFixture({ defaultPage });
    const browser = createMemoryWorkbenchPageLocationBrowser();
    browser.replace(first.browser.current());
    first.open("paint");
    browser.push(first.browser.current());
    browser.back();
    const start = ["project", defaultPage?.id];
    const reloaded = appFixture({ browser, persistence: first.persistence, defaultPage });
    expect(reloaded.at()).toEqual(start);
    reloaded.browser.forward();
    expect(reloaded.at()).toEqual(["example.paint", "paint"]);
  });

test("a project root left by a page that could not load still reopens that page", () => {
  const persistence = createMemoryWorkbenchPageLocationPersistence();
  persistence.save("p1", { location: { page: ref("late") } });
  const app = appFixture({ persistence });
  expect(app.at()).toEqual(["project", undefined]);
  app.core.pages.registerPage({
    id: "late",
    ref: ref("late"),
    path: "late",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  app.core.pageLocations.boot("p1");
  expect(app.at()).toEqual(["project", "late"]);
});

test("a saved or replayed project root ignores an app mode recorded before roots belonged to the project", () => {
  const persistence = createMemoryWorkbenchPageLocationPersistence();
  persistence.save("p1", { modeId: "example.paint" });
  const saved = appFixture({ persistence });
  expect(saved.at()).toEqual(["project", undefined]);
  saved.open("paint");
  saved.browser.push({
    url: "/projects/p1",
    state: { kind: "pstdio.page-location", projectId: "p1", index: 2, modeId: "example.paint" },
  });
  saved.browser.push({ url: paintUrl });
  saved.browser.back();
  expect(saved.at()).toEqual(["project", undefined]);
});

test("a way out whose resource was removed falls back to the project", async () => {
  const app = appFixture();
  app.core.pages.registerPage({
    id: "canvas",
    ref: ref("canvas"),
    path: "canvas",
    modeId: "example.paint",
    resource: { kinds: [{ kind: "resource-kind", id: "canvas" }] },
    main: { kind: "panels" },
    slots: [],
  });
  app.open("tickets");
  app.core.pageLocations.navigate({ kind: "page", page: ref("canvas"), resource: { type: "canvas", id: "one" } });
  app.open("player");
  app.core.pageLocations.removeResource({ type: "canvas", id: "one" }, []);
  await app.leave();
  expect(app.at()).toEqual(["project", "tickets"]);
});

test("the way out belongs to the selected project", () => {
  const app = appFixture({ defaultPage: ref("home") });
  app.open("tickets");
  app.core.pageLocations.setProject("p2");
  app.open("paint");
  app.core.pageLocations.navigateToProject();
  expect(app.at()).toEqual(["project", "home"]);
});

test("Back leads out of an app that starts the history", () => {
  const app = appFixture({ url: paintUrl });
  const { historyStore } = app.core.pageLocations;
  expect(historyStore.getState().canGoBack).toBe(true);
  app.core.pageLocations.goBack();
  expect(app.at()).toEqual(["project", undefined]);
  app.core.pageLocations.goBack();
  expect(app.at()).toEqual(["example.paint", "paint"]);
  expect(historyStore.getState()).toEqual({ canGoBack: true, canGoForward: true });
  const root = appFixture();
  expect(root.core.pageLocations.historyStore.getState().canGoBack).toBe(false);
});

test("only an app mode offers a way out", () => {
  const app = appFixture();
  expect(app.core.commands.isCommandVisible("workbench.mode.leave")).toBe(false);
  app.open("paint");
  expect(app.core.commands.isCommandVisible("workbench.mode.leave")).toBe(true);
});

test("a remembered project page that has since moved into an app does not hold the user in that app", () => {
  const persistence = createMemoryWorkbenchPageLocationPersistence();
  const paint = { page: ref("paint") };
  persistence.save("p1", { location: paint, modeId: "example.paint", rootLevel: paint });
  const app = appFixture({ persistence, defaultPage: ref("home"), url: paintUrl });
  expect(app.at()).toEqual(["example.paint", "paint"]);
  app.core.pageLocations.navigateToProject();
  expect(app.at()).toEqual(["project", "home"]);
});
