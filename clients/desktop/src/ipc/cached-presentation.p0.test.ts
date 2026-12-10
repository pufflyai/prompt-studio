import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { IpcMain, IpcMainInvokeEvent, WebContents } from "electron";
import { DESKTOP_CHANNELS } from "../desktop-api";
import type { DesktopState } from "../lifecycle/lifecycle-machine";
import type { DesktopWindowController } from "../windows/window-controller";
import { registerDesktopIpc } from "./register-desktop-ipc";

class TestIpc extends EventEmitter {
  handlers = new Map<string, Parameters<IpcMain["handle"]>[1]>();
  handle(channel: string, handler: Parameters<IpcMain["handle"]>[1]) {
    this.handlers.set(channel, handler);
  }
  handleOnce(channel: string, handler: Parameters<IpcMain["handle"]>[1]) {
    this.handle(channel, handler);
  }
  removeHandler(channel: string) {
    this.handlers.delete(channel);
  }
}

const runtime = { instanceId: "runtime", origin: "http://127.0.0.1:43127" as const, ownerType: "desktop" as const };
const setup = () => {
  const ipc = new TestIpc();
  let state: DesktopState = { kind: "workbench", runtime };
  let reveals = 0;
  // Native handles are mocked at the IPC boundary; unit tests never create desktop windows.
  const lifecycle = { id: 1, mainFrame: { url: "pstdio://lifecycle/index.html" } } as unknown as WebContents;
  const workbench = { id: 2, mainFrame: { url: runtime.origin } } as unknown as WebContents;
  const controller = {
    lifecycleUrl: "pstdio://lifecycle/index.html",
    runtimeOrigin: () => runtime.origin,
    window: { webContents: lifecycle },
    webContents: () => [lifecycle, workbench],
    showCachedPresentation: () => {
      reveals++;
    },
  } as unknown as DesktopWindowController;
  const noop = () => {};
  const done = async () => {};
  const stop = registerDesktopIpc({
    ipcMain: ipc,
    windows: () => [controller],
    getState: () => state,
    saveFile: done,
    appInfo: () => ({ platform: "test", version: "test" }),
    cancelQuit: done,
    checkForUpdates: done,
    restartToInstallUpdate: done,
    takeUpdateNotice: () => undefined,
    updateChannel: { choice: () => null, set: noop },
    confirmQuit: done,
    copyDiagnostics: noop,
    getStartupAppearance: () => undefined,
    setStartupAppearance: noop,
    getWorkbenchState: () => ({ values: {} }),
    getProjectTabs: () => ({ projectIds: [] }),
    setProjectTabs: done,
    openWindow: done,
    takeWindowLaunch: () => null,
    confirmProjectWindow: noop,
    openLogs: noop,
    revealInFinder: noop,
    quitApp: done,
    retryRuntime: done,
    reportWorkbenchError: noop,
    setWorkbenchItem: noop,
    performance: { enabled: false, setEnabled: done, snapshot: noop, reportFrames: noop, reportRendererState: noop },
  });
  const invoke = (sender = workbench, senderFrame = sender.mainFrame) =>
    ipc.handlers.get(DESKTOP_CHANNELS.showCachedPresentation)!({ sender, senderFrame } as IpcMainInvokeEvent);
  return {
    invoke,
    stop,
    lifecycle,
    workbench,
    reveals: () => reveals,
    state: (next: DesktopState) => {
      state = next;
    },
  };
};

test("reveals a preparing project window against an already ready owned runtime", () => {
  const fixture = setup();
  try {
    fixture.invoke();
    expect(fixture.reveals()).toBe(1);
  } finally {
    fixture.stop();
  }
});

test("retains startup reveal and rejects recovery, closing and untrusted senders", () => {
  const fixture = setup();
  try {
    fixture.state({ kind: "starting", phase: "database" });
    fixture.invoke();
    expect(fixture.reveals()).toBe(1);
    fixture.invoke(fixture.lifecycle);
    expect(fixture.reveals()).toBe(1);
    for (const state of [
      { kind: "closing" },
      { kind: "detached" },
      { kind: "recovery", error: { code: "unexpected_exit", message: "stopped", actions: ["retry"] } },
    ] satisfies DesktopState[]) {
      fixture.state(state);
      fixture.invoke();
    }
    expect(fixture.reveals()).toBe(1);
    fixture.state({ kind: "workbench", runtime });
    expect(() =>
      fixture.invoke(fixture.workbench, { url: runtime.origin } as typeof fixture.workbench.mainFrame),
    ).toThrow("untrusted");
    expect(() => fixture.invoke({ ...fixture.workbench, id: 99 } as WebContents)).toThrow("untrusted");
    expect(fixture.reveals()).toBe(1);
  } finally {
    fixture.stop();
  }
});
