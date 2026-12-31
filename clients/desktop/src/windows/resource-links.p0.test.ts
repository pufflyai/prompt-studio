import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { App } from "electron";
import { connectResourceLinks } from "./resource-links";
import type { DesktopWindowController } from "./window-controller";

const link = "pst://extension-resource/ticket/one%2Ftwo?extensionId=pstdio.planner&projectId=project";
const resource = { type: "ticket", id: "one/two", extensionId: "pstdio.planner", projectId: "project" };
const controller = () => {
  const events: string[] = [];
  const window = {
    isDestroyed: () => false,
    isMinimized: () => true,
    restore: () => events.push("restore"),
    show: () => events.push("show"),
    focus: () => events.push("focus"),
  };
  return { events, window, notifyResourceLink: () => events.push("link") } as unknown as DesktopWindowController & {
    events: string[];
  };
};

test("a startup URL waits for the primary workbench and is consumed just once", () => {
  const app = new EventEmitter();
  let primary: DesktopWindowController | null = null;
  const links = connectResourceLinks(
    app as App,
    ["app", link, "--flag"],
    () => primary,
    () => undefined,
  );
  primary = controller();
  expect(links.take(controller())).toBeUndefined();
  expect(links.take(primary)).toEqual(resource);
  expect(links.take(primary)).toBeUndefined();
  app.emit("second-instance", {}, ["app", link.replace("pst:", "pstdio:")]);
  expect(links.take(primary)).toEqual(resource);
  expect(links.take(primary)).toBeUndefined();
});

test("macOS URLs and forwarded launches restore the window that owns the project", () => {
  const app = new EventEmitter();
  const primary = controller();
  const other = controller();
  const links = connectResourceLinks(
    app as App,
    [],
    () => primary,
    (id) => (id === "project" ? other : undefined),
  );
  let prevented = false;
  app.emit(
    "open-url",
    {
      preventDefault: () => {
        prevented = true;
      },
    },
    link,
  );
  expect(prevented).toBe(true);
  expect(links.take(primary)).toBeUndefined();
  expect(links.take(other)).toEqual(resource);
  app.emit("second-instance", {}, ["app", "--flag", link.replace("pst:", "PST:")]);
  expect(links.take(other)).toEqual(resource);
  expect(other.events).toEqual(["restore", "show", "focus", "link", "restore", "show", "focus", "link"]);
  expect(primary.events).toEqual([]);
  app.emit("second-instance", {}, ["app"]);
  expect(primary.events).toEqual(["restore", "show", "focus"]);
});

test("a web page that only opens the app brings back its window on macOS", () => {
  const app = new EventEmitter();
  const primary = controller();
  const links = connectResourceLinks(
    app as App,
    [],
    () => primary,
    () => undefined,
  );
  app.emit("open-url", { preventDefault: () => {} }, "pst://open");
  expect(primary.events).toEqual(["restore", "show", "focus"]);
  expect(links.take(primary)).toBeUndefined();
});

test("external inputs cannot supply lifecycle pages, unscoped resources or extra parameters", () => {
  const primary = controller();
  for (const uri of [
    "pstdio://lifecycle/index.html",
    "pst://lifecycle/index.html",
    link.replace("pst:", "pstdio:").replace("extension-resource", "other"),
    "https://example.com",
    link.split("?")[0]!,
    link.replace("one", "%00"),
    link.replace("projectId=project", "projectId=%ZZ"),
    `${link}#fragment`,
    `${link}&command=run`,
    `${link}&projectId=two`,
    link.replace("extension-resource", "user@extension-resource"),
  ]) {
    const links = connectResourceLinks(
      new EventEmitter() as App,
      [uri],
      () => primary,
      () => undefined,
    );
    expect(links.take(primary)).toBeUndefined();
  }
  expect(primary.events).toEqual([]);
});
