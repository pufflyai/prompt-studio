import { expect, test } from "bun:test";
import { navigate, page, panel } from "../../model/controllers/composition/placement-lifecycle-test-support";
import { nativeTextFixture as fixture } from "./native-text-presentation.test-fixture";
import { createRetainedTextPresentation } from "./retained-text-presentation";

test("native Markdown uses the selected public session and drains its close handlers before removing the placement", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    session.transact((text) => text.insert(text.length, " LOCAL"));
    await session.flush();
    expect(f.document.getText("content").toString()).toBe("source LOCAL");
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const stop = session.beforeClose(async () => {
      entered.resolve();
      await release.promise;
    });
    const closing = f.workbench.closePlacement(f.placement.placementIdentity!);
    await entered.promise;
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(true);
    expect(f.calls).not.toContain("disconnect");
    release.resolve();
    await closing;
    stop();
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(false);
    expect(f.calls.filter((op) => op === "initial")).toHaveLength(1);
    expect(f.calls).not.toContain("current");
    expect(f.calls).not.toContain("register");
    expect(f.calls.indexOf("close")).toBeLessThan(f.calls.indexOf("disconnect"));
    await f.presentation.close();
    await expect(f.presentation.open()).rejects.toMatchObject({ code: "session_closed" });
  } finally {
    await f.stop();
  }
});

test("a pinned text presentation remains editable after leaving and returning to its page", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    f.workbench.pinPlacement(f.placement.placementIdentity!, true);
    await f.workbench.navigation.openTarget(navigate("other-workspace"));
    await f.workbench.navigation.openTarget(navigate("workspace"));
    expect(f.workbench.layout.getActivePanel("side")?.instanceId).toBe(f.placement.instanceId);
    session.transact((text) => text.insert(text.length, " moved"));
    await session.flush();
    expect(f.document.getText("content").toString()).toBe("source moved");
  } finally {
    await f.stop();
  }
});

test("a native text presentation can first connect after its viewer moves", async () => {
  const f = fixture();
  try {
    await f.workbench.navigation.openPanel({ panel, region: "side", resource: f.placement.resource });
    const destination = f.workbench.layout.getActivePanel("side");
    expect(destination?.resource?.id).toBe("document");
    expect(destination?.placementIdentity).not.toEqual(f.placement.placementIdentity);

    const session = await f.presentation.open();
    session.transact((text) => text.insert(text.length, " moved"));
    await session.flush();
    expect(f.document.getText("content").toString()).toBe("source moved");
  } finally {
    await f.stop();
  }
});

test("a native text session stays editable when its tab opens as a standalone page", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    f.workbench.pages.registerPage({
      id: "file",
      ref: page("file"),
      path: "file",
      modeId: "edit",
      parentId: "workspace",
      resource: { kinds: [{ kind: "resource-kind", id: "file" }] },
      view: { kind: "view", id: "editor" },
    });
    await f.workbench.navigation.openPage({ page: page("file"), resource: f.placement.resource });
    session.transact((text) => text.insert(text.length, " still open"));
    await session.flush();
    expect(f.document.getText("content").toString()).toBe("source still open");
    expect(f.calls.filter((op) => op === "open")).toHaveLength(1);
  } finally {
    await f.stop();
  }
});

test("closing a moved native text viewer keeps its draft when the save fails", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    await f.workbench.navigation.openPanel({ panel, region: "side", resource: f.placement.resource });
    const destination = f.workbench.layout.getActivePanel("side")!;
    f.refuseSubmit(true);
    session.transact((text) => text.insert(text.length, " unsaved"));

    await expect(Promise.resolve(f.workbench.closePlacement(destination.placementIdentity!))).rejects.toMatchObject({
      code: "source_unavailable",
    });
    expect(f.workbench.layout.getActivePanel("side")?.instanceId).toBe(destination.instanceId);
    expect(session.getSnapshot().text.toString()).toBe("source unsaved");
    f.refuseSubmit(false);
    await f.workbench.closePlacement(destination.placementIdentity!);
    expect(f.document.getText("content").toString()).toBe("source unsaved");
  } finally {
    f.refuseSubmit(false);
    await f.stop();
  }
});

test("native Retry recovers failed initial admission and retains an already admitted public session", async () => {
  const f = fixture();
  f.refuseConnection();
  try {
    await expect(f.presentation.open()).rejects.toMatchObject({ code: "source_unavailable" });
    const session = await f.presentation.retry();
    session.transact((text) => text.insert(text.length, " kept"));
    expect(await f.presentation.retry()).toBe(session);
    expect(f.calls.filter((call) => call === "open")).toHaveLength(1);
    expect(f.document.getText("content").toString()).toBe("source kept");
  } finally {
    await f.stop();
  }
});

test("native close owns an opening public session until it can release the same member", async () => {
  const f = fixture();
  f.holdOpen();
  try {
    const opening = f.presentation.open();
    await f.entered;
    const closing = f.workbench.closePlacement(f.placement.placementIdentity!);
    expect(f.calls).not.toContain("disconnect");
    await expect(f.presentation.retry()).rejects.toMatchObject({ code: "session_closed" });
    f.resume();
    await opening;
    await closing;
    expect(f.calls.filter((call) => call === "connect")).toHaveLength(1);
    expect(f.calls.filter((call) => call === "open")).toHaveLength(1);
    expect(f.calls).toContain("close");
    expect(f.calls).toContain("disconnect");
  } finally {
    await f.stop();
  }
});

test("a failed native Retry keeps the admitted public session and its unacknowledged text", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    f.refuseSubmit(true);
    session.transact((text) => text.insert(text.length, " kept"));
    await expect(f.presentation.retry()).rejects.toMatchObject({ code: "source_unavailable" });
    expect(session.getSnapshot().pending).toBe(true);
    expect(session.getSnapshot().text.toString()).toBe("source kept");
    f.refuseSubmit(false);
    expect(await f.presentation.retry()).toBe(session);
    expect(f.calls.filter((call) => call === "connect")).toHaveLength(1);
    expect(f.calls.filter((call) => call === "open")).toHaveLength(1);
    expect(f.document.getText("content").toString()).toBe("source kept");
  } finally {
    await f.stop();
  }
});

test("resource removal retains a public editor through its close finalizers", async () => {
  const f = fixture();
  const release = Promise.withResolvers<void>();
  const removed = Promise.withResolvers<void>();
  const removal = f.workbench.resources.onDidRemove(() => {
    if (!f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)) removed.resolve();
  });
  try {
    const session = await f.presentation.open();
    const entered = Promise.withResolvers<void>();
    const stop = session.beforeClose(async () => {
      entered.resolve();
      await release.promise;
    });
    f.workbench.resources.removed(f.placement.resource!);
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(true);
    await entered.promise;
    release.resolve();
    await removed.promise;
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(false);
    stop();
  } finally {
    release.resolve();
    removal.dispose();
    await f.stop();
  }
});

test("removing a view during failed admission closes it without inventing a recovery draft", async () => {
  const f = fixture();
  const settled = Promise.withResolvers<void>();
  const notification = f.workbench.notifications.subscribe((event) => {
    if (event.type === "show") settled.resolve();
  });
  const removal = f.workbench.resources.onDidRemove(() => {
    if (!f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)) settled.resolve();
  });
  try {
    f.holdConnection();
    f.refuseConnection();
    const opening = f.presentation.open().catch((error: unknown) => error);
    await f.connectionEntered;
    f.workbench.resources.removed(f.placement.resource!);
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(true);
    f.resume();
    expect(await opening).toMatchObject({ code: "source_unavailable" });
    await settled.promise;
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(false);
    expect(f.workbench.notifications.listNotifications()).toEqual([]);
  } finally {
    notification.dispose();
    removal.dispose();
    await f.stop();
  }
}, 10_000);

test("resource removal preserves an active public draft even without pending parent frames", async () => {
  const f = fixture();
  const session = await f.presentation.open();
  const draft = session.createDraft();
  const refused = Promise.withResolvers<void>();
  const completed = Promise.withResolvers<void>();
  const notification = f.workbench.notifications.subscribe((event) => {
    if (event.type === "show" && event.notification.inlineTarget === f.placement.instanceId) completed.resolve();
  });
  const stop = session.subscribe(() => {
    if (session.getSnapshot().error?.code === "draft_active") refused.resolve();
  });
  try {
    draft.text.insert(draft.text.length, " tentative");
    expect(session.getSnapshot().pending).toBe(false);
    f.workbench.resources.removed(f.placement.resource!);
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(true);
    await refused.promise;
    await completed.promise;
    expect(session.getSnapshot().error?.code).toBe("draft_active");
    expect(draft.text.toString()).toBe("source tentative");
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(true);
    draft.cancel();
  } finally {
    stop();
    notification.dispose();
    draft.cancel();
    await f.stop();
  }
});

test("only authoritative removal lets the user explicitly close a refused public draft", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    f.refuseSubmit(true);
    session.transact((text) => text.insert(text.length, " recover me"));
    await expect(session.flush()).rejects.toMatchObject({ code: "source_unavailable" });
    await expect(f.workbench.closePlacement(f.placement.placementIdentity!)).rejects.toMatchObject({
      code: "source_unavailable",
    });
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(true);
    expect(session.getSnapshot().text.toString()).toBe("source recover me");
    f.workbench.resources.removed(f.placement.resource!);
    await f.workbench.closePlacement(f.placement.placementIdentity!);
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(false);
    expect(f.document.getText("content").toString()).toBe("source");
  } finally {
    f.refuseSubmit(false);
    await f.stop();
  }
});

test("departed native views release only their admitted member and keep refused drafts recoverable", async () => {
  const f = fixture();
  try {
    const session = await f.presentation.open();
    const draft = session.createDraft();
    draft.text.insert(draft.text.length, " private");
    f.workbench.modePlacements.closePlacement(f.placement.placementIdentity!);
    await expect(f.presentation.close()).rejects.toMatchObject({ code: "draft_active" });
    expect(draft.text.toString()).toBe("source private");
    expect(f.calls).not.toContain("disconnect");
    expect(draft.cancel()).toBe(true);
    await f.presentation.close();
    expect(f.calls).toContain("close");
    expect(f.calls).toContain("disconnect");
    await expect(f.presentation.open()).rejects.toMatchObject({ code: "session_closed" });
  } finally {
    await f.stop();
  }
});

test("retained native reopening cannot replace a refused private draft and retries its owner after cancellation", async () => {
  const f = fixture();
  const owner = createRetainedTextPresentation(f.connect);
  try {
    const session = await owner.open();
    const draft = session.createDraft();
    draft.text.insert(draft.text.length, " private");
    expect(owner.owns(session)).toBe(true);
    await expect(owner.close()).rejects.toMatchObject({ code: "draft_active" });
    expect(owner.owns(session)).toBe(false);
    await expect(owner.open()).rejects.toMatchObject({ code: "draft_active" });
    expect(f.calls.filter((call) => call === "open")).toHaveLength(1);
    expect(draft.text.toString()).toBe("source private");
    expect(draft.cancel()).toBe(true);
    const next = await owner.retry();
    expect(next).not.toBe(session);
    expect(owner.owns(next)).toBe(true);
    expect(f.calls.filter((call) => call === "open")).toHaveLength(2);
    expect(f.calls.indexOf("disconnect")).toBeLessThan(f.calls.lastIndexOf("connect"));
    await owner.close();
  } finally {
    await f.stop();
  }
});

test.each([
  "retry",
  "resume",
] as const)("%s replaces a disposed retained text connection and the replacement can save edits", async (action) => {
  const f = fixture();
  const owner = createRetainedTextPresentation(f.connect);
  try {
    const session = await owner.open();
    f.setConnectionDisposed(true);
    const disconnected = Promise.withResolvers<void>();
    const stop = session.subscribe(() => {
      if (session.getSnapshot().error?.code === "session_closed") disconnected.resolve();
    });
    session.setSelection(null);
    await disconnected.promise;
    stop();

    const recovered = await owner[action]();
    expect(recovered).not.toBe(session);
    expect(owner.owns(recovered)).toBe(true);
    expect(recovered.getSnapshot().error).toBeUndefined();
    expect(f.calls.indexOf("disconnect")).toBeLessThan(f.calls.lastIndexOf("connect"));
    recovered.transact((text) => text.insert(text.length, " recovered"));
    await recovered.flush();
    expect(f.document.getText("content").toString()).toBe("source recovered");
  } finally {
    f.setConnectionDisposed(false);
    await owner.close();
    await f.stop();
  }
});

test.each([
  "before submit",
  "after submit",
  "failed recovery",
  "refused reopen",
  "refused close",
  "source changed",
] as const)("Retry saves pending updates on a new connection without overwriting concurrent edits (%s)", async (scenario) => {
  const f = fixture();
  const owner = createRetainedTextPresentation(f.connect);
  const session = await owner.open();
  try {
    if (scenario === "after submit") f.loseSubmitReply();
    else f.setConnectionDisposed(true);
    session.transact((text) => text.insert(text.length, " unsaved"));
    await expect(session.flush()).rejects.toMatchObject({ code: "session_closed" });
    f.document.getText("content").insert(0, "remote ");
    if (scenario === "source changed") {
      f.changeSource();
      await expect(owner.retry()).rejects.toMatchObject({ code: "source_retired" });
      expect(session.getSnapshot().pending).toBe(true);
      expect(session.getSnapshot().text.toString()).toBe("source unsaved");
      expect(f.document.getText("content").toString()).toBe("remote source");
      return;
    }
    if (scenario === "refused close") {
      await expect(owner.close()).rejects.toMatchObject({ code: "session_closed" });
      expect(owner.owns(session)).toBe(true);
      expect(await owner.resume()).toBe(session);
    }
    if (scenario === "refused reopen") {
      await expect(owner.open()).rejects.toMatchObject({ code: "session_closed" });
      expect(owner.owns(session)).toBe(true);
    }
    if (scenario === "failed recovery") {
      f.refuseConnection();
      await expect(owner.retry()).rejects.toMatchObject({ code: "source_unavailable" });
      expect(owner.owns(session)).toBe(true);
      expect(session.getSnapshot().pending).toBe(true);
    }
    const recovered = await owner.retry();
    expect(recovered).toBe(session);
    expect(session.getSnapshot().pending).toBe(false);
    expect(session.getSnapshot().error).toBeUndefined();
    expect(session.getSnapshot().text.toString()).toBe("remote source unsaved");
    expect(f.calls.filter((call) => call === "replayed")).toHaveLength(1);
    session.transact((text) => text.insert(text.length, " again"));
    await session.flush();
    expect(f.document.getText("content").toString()).toBe("remote source unsaved again");
  } finally {
    if (session.getSnapshot().pending) f.workbench.resources.removed(f.placement.resource!);
    await owner.close();
    await f.stop();
  }
});

test("retained native reopening waits for the admitted close finalizer before successor admission", async () => {
  const f = fixture();
  const owner = createRetainedTextPresentation(f.connect);
  const release = Promise.withResolvers<void>();
  try {
    const session = await owner.open();
    const entered = Promise.withResolvers<void>();
    session.beforeClose(async () => {
      entered.resolve();
      await release.promise;
    });
    const closing = owner.close();
    await entered.promise;
    const reopening = owner.open();
    expect(f.calls.filter((call) => call === "open")).toHaveLength(1);
    release.resolve();
    await closing;
    expect(await reopening).not.toBe(session);
    expect(f.calls.filter((call) => call === "open")).toHaveLength(2);
    await owner.close();
  } finally {
    release.resolve();
    await f.stop();
  }
});

test("ordinary close drains both an opening native editor and its replacement presentation", async () => {
  const f = fixture();
  f.holdOpen();
  const replacement = f.connect();
  try {
    const opening = f.presentation.open();
    await f.entered;
    const closing = Promise.resolve(f.workbench.closePlacement(f.placement.placementIdentity!));
    const successor = replacement.open();
    const disposing = f.presentation.close();
    const completed = Promise.allSettled([opening, successor, disposing, closing]);
    await f.waitConnections(2);
    f.resume();
    const results = await completed;
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
    expect(f.workbench.host.getOpenPlacementIds().has(f.placement.instanceId)).toBe(false);
    expect(f.calls.filter((call) => call === "close")).toHaveLength(2);
  } finally {
    f.resume();
    await replacement.close();
    await f.stop();
  }
});

test("Retry reconnects the parent before saving a frozen editor draft", async () => {
  const f = fixture();
  const owner = createRetainedTextPresentation(f.connect);
  const session = await owner.open();
  const draft = session.createDraft();
  draft.text.insert(draft.text.length, " draft");
  f.setConnectionDisposed(true);
  try {
    await expect(draft.commit()).rejects.toMatchObject({ code: "session_closed" });
    expect(session.getSnapshot().pending).toBe(true);
    await owner.retry();
    expect(session.getSnapshot().pending).toBe(false);
    expect(f.document.getText("content").toString()).toBe("source draft");
    session.transact((text) => text.insert(0, "more "));
    await session.flush();
    expect(f.document.getText("content").toString()).toBe("more source draft");
  } finally {
    if (session.getSnapshot().pending) f.workbench.resources.removed(f.placement.resource!);
    await owner.close();
    await f.stop();
  }
});
