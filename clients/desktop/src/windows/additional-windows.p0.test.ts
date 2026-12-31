import { expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { App } from "electron";
import { DesktopAdditionalWindows } from "./additional-windows";
import { connectResourceLinks } from "./resource-links";
import type { DesktopWindowController } from "./window-controller";

const fakeWindow = () => {
  const events = new EventEmitter();
  let destroyed = false;
  const close = () => {
    let prevented = false;
    events.emit("close", {
      preventDefault: () => {
        prevented = true;
      },
    });
    if (!prevented) {
      destroyed = true;
      events.emit("closed");
    }
  };
  return {
    window: Object.assign(events, {
      close,
      isDestroyed: () => destroyed,
      isMinimized: () => false,
      show: mock(() => {}),
      focus: mock(() => {}),
    }),
    notifyResourceLink: mock(() => {}),
    notifyUpdate: mock(() => {}),
    createAdditional: fakeWindow,
    showWorkbench: async () => {},
    showLifecycle: async () => {},
  } as unknown as DesktopWindowController;
};

test("closing either project leaves its sibling running and only closing the last requests quit", async () => {
  const windows = new DesktopAdditionalWindows();
  const first = fakeWindow();
  let quits = 0;
  const promote = mock((_controller: DesktopWindowController) => {});
  windows.attach(first, {
    promote,
    allowQuit: () => false,
    requestQuit: () => {
      quits++;
    },
    recover: () => {},
  });
  const open = async (projectId: string) => {
    await windows.open(first, {} as never, undefined, { projectId });
    return windows.list().at(-1)!;
  };
  const second = await open("second");
  const third = await open("third");
  windows.notifyUpdate();
  for (const controller of [first, second, third]) expect(controller.notifyUpdate).toHaveBeenCalledTimes(1);
  third.window.close();
  expect(windows.primary()).toBe(first);
  first.window.close();
  expect(quits).toBe(0);
  expect(windows.primary()).toBe(second);
  expect(promote).toHaveBeenCalledTimes(1);
  expect(promote).toHaveBeenCalledWith(second);
  windows.notifyUpdate();
  expect(second.notifyUpdate).toHaveBeenCalledTimes(2);
  expect(first.notifyUpdate).toHaveBeenCalledTimes(1);
  expect(windows.list()).toEqual([second]);
  expect(windows.getTabs(second)).toEqual({ projectIds: ["second"] });
  windows.closeAllExceptPrimary();
  second.window.close();
  expect(quits).toBe(1);
  expect(second.window.isDestroyed()).toBe(false);
});

test("an OS link opens a project window when only a detached tab survives", async () => {
  const windows = new DesktopAdditionalWindows();
  const first = fakeWindow();
  windows.attach(first, {
    promote: mock(() => {}),
    allowQuit: () => false,
    requestQuit: mock(() => {}),
    recover: mock(() => {}),
  });
  await windows.open(first, {} as never, undefined, { projectId: "local", tab: "detached" });
  first.window.close();
  const detached = windows.primary()!;
  const app = new EventEmitter();
  const open = mock((source: DesktopWindowController, projectId: string) =>
    windows.open(source, {} as never, undefined, { projectId }),
  );
  const links = connectResourceLinks(app as App, [], windows.primary, (id) => windows.forProject(id, open));
  const link = "pst://extension-resource/ticket/one?extensionId=pstdio.planner&projectId=other";
  app.emit("second-instance", {}, ["app", link]);
  expect(open).toHaveBeenCalledWith(detached, "local");
  await open.mock.results[0]!.value;
  const project = windows.primary()!;
  expect(project).not.toBe(detached);
  expect(detached.window.isDestroyed()).toBe(false);
  expect(links.take(detached)).toBeUndefined();
  expect(links.take(project)).toEqual({ type: "ticket", id: "one", extensionId: "pstdio.planner", projectId: "other" });
  expect(links.take(project)).toBeUndefined();
  app.emit("second-instance", {}, ["app", link]);
  expect(open).toHaveBeenCalledTimes(1);
  expect(links.take(project)?.id).toBe("one");
});
