import { expect, test } from "bun:test";
import { createDesktopUpdateNotifications } from "./desktop-update-notifications";

test("an update completed before the workbench connects stays available without opening a dialog", () => {
  const recorded: string[] = [];
  let changed = 0;
  const notifications = createDesktopUpdateNotifications({
    currentVersion: "1.0.0",
    receipt: {
      recordDownload: (version) => {
        recorded.push(version);
      },
      consumeInstalled: () => false,
    },
    onNotice: () => changed++,
    logError: () => {},
  });
  notifications.downloaded("2.0.0");
  expect(recorded).toEqual(["2.0.0"]);
  expect(changed).toBe(1);
  const ready = { kind: "progress", upgrade: { version: "2.0.0" } };
  expect(notifications.take("2.0.0")).toMatchObject(ready);
  expect(notifications.take("2.0.0")).toMatchObject(ready);
});

test("completed native results replace progress and survive its cleanup", () => {
  const notifications = createDesktopUpdateNotifications({
    currentVersion: "1.0.0",
    receipt: { recordDownload: () => {}, consumeInstalled: () => false },
    onNotice: () => {},
    logError: () => {},
  });
  notifications.progress("checking");
  expect(notifications.take()).toMatchObject({ kind: "progress", title: expect.any(String) });
  notifications.progress("downloading");
  notifications.downloaded("2.0.0");
  notifications.progress(undefined);
  expect(notifications.take("2.0.0")).toMatchObject({
    kind: "progress",
    title: null,
    upgrade: { version: "2.0.0" },
  });
  expect(notifications.take("2.0.0")).toMatchObject({
    upgrade: { version: "2.0.0" },
  });

  notifications.progress("checking");
  expect(notifications.take()).toBeDefined();
  notifications.progress(undefined);
  expect(notifications.take()).toEqual({ kind: "progress", title: null });
});

test("an interactive check keeps an unread installed update notice", () => {
  const notifications = createDesktopUpdateNotifications({
    currentVersion: "2.0.0",
    receipt: { recordDownload: () => {}, consumeInstalled: () => true },
    onNotice: () => {},
    logError: () => {},
  });
  notifications.installed();
  notifications.progress("checking");
  const checking = notifications.take();
  expect(checking).toMatchObject({
    kind: "progress",
    title: expect.any(String),
    installed: { level: "info", message: expect.stringContaining("2.0.0") },
  });

  notifications.progress(undefined);
  expect(notifications.take()).toEqual({ kind: "progress", title: null });
});

test("installation and check outcomes both survive a fast check before the workbench connects", () => {
  const notifications = createDesktopUpdateNotifications({
    currentVersion: "2.0.0",
    receipt: { recordDownload: () => {}, consumeInstalled: () => true },
    onNotice: () => {},
    logError: () => {},
  });
  notifications.installed();
  notifications.progress("checking");
  notifications.notAvailable();
  expect(notifications.take()).toMatchObject({
    kind: "progress",
    title: null,
    installed: { message: expect.stringContaining("2.0.0") },
    outcome: { level: "info" },
  });
  expect(notifications.take()).toBeUndefined();
});

test("download completion replaces a check result that has not reached the renderer", () => {
  const notifications = createDesktopUpdateNotifications({
    currentVersion: "1.0.0",
    receipt: { recordDownload: () => {}, consumeInstalled: () => false },
    onNotice: () => {},
    logError: () => {},
  });
  notifications.failed(new Error("Network unavailable"));
  notifications.downloaded("2.0.0");
  expect(notifications.take("2.0.0")).toEqual({
    kind: "progress",
    title: undefined,
    upgrade: { version: "2.0.0" },
  });
});

test("every connected project can clear its own progress when an update finishes", () => {
  const notifications = createDesktopUpdateNotifications({
    currentVersion: "1.0.0",
    receipt: { recordDownload: () => {}, consumeInstalled: () => false },
    onNotice: () => {},
    logError: () => {},
  });
  const first = {},
    second = {};
  notifications.progress("downloading");
  for (const owner of [first, second]) expect(notifications.take(undefined, owner)?.title).toBeTruthy();
  notifications.downloaded("2.0.0");
  for (const owner of [first, second])
    expect(notifications.take("2.0.0", owner)).toMatchObject({ title: null, upgrade: { version: "2.0.0" } });
});

test("every open project receives one installation and check result without replay in later windows", () => {
  const owners = [{}, {}];
  const options = {
    currentVersion: "2.0.0",
    receipt: { recordDownload: () => {}, consumeInstalled: () => true },
    recipients: () => owners,
    onNotice: () => {},
    logError: () => {},
  };
  const notices = createDesktopUpdateNotifications(options);
  notices.installed();
  notices.progress("checking");
  notices.failed(new Error("offline"));
  for (const owner of owners) {
    expect(notices.take(undefined, owner)).toMatchObject({
      installed: { level: "info" },
      outcome: { level: "error" },
      title: null,
    });
    expect(notices.take(undefined, owner)).toBeUndefined();
  }
  expect(notices.take(undefined, {})).not.toHaveProperty("outcome");
});
