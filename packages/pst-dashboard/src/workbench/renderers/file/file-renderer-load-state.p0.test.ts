import { describe, expect, test } from "bun:test";
import { CommandOutcomeError, createScopedQueryClient } from "@pstdio/sdk/extensions";
import {
  attachFileStorageVersions,
  fileStorageVersions,
} from "../../extension-host/contributions/file-storage-versions";
import type { RegisteredFileRendererContribution } from "../../model";
import { classifyApiWrite } from "../../model/registries/mutations/operation-failures";
import { createFileEditController } from "./file-renderer-edit-state";
import {
  acceptFileRendererLoad,
  createFileContentCache,
  getFileContentCache,
  type LoadedFile,
  saveLoadedFile,
} from "./file-renderer-load-state";

let documents = 0;

// Runs the sequence the renderer view runs: the view mounts the cached document,
// the controller asks for a load, and the updater returned by the load becomes
// the new React state. The editor is uncontrolled, so it only shows the new
// content when `editorRevision` changes.
const createHarness = (input?: { failSaves?: number }) => {
  let failsLeft = input?.failSaves ?? 0;
  let revision = 0;
  let stored = { content: "original body", revision: "0" };
  let loaded: LoadedFile | null = null;
  let loads = 0;
  const loadKey = `planner.ticketContent:ticket-${++documents}`;
  const cache = createFileContentCache();
  const applyLoad = (key = loadKey) => {
    const update = acceptFileRendererLoad(stored, key, controller);
    if (update) {
      cache.store(key, stored);
      loaded = update(loaded);
    }
  };
  const controller = createFileEditController({
    binding: { rendererId: "planner.ticketContent", instanceId: "planner.ticketEditor:1" },
    debounceMs: 600,
    load: () => {
      loads += 1;
      applyLoad();
    },
    save: async (value) => {
      if (failsLeft > 0) {
        failsLeft -= 1;
        throw new Error("save failed");
      }
      revision += 1;
      stored = { content: value, revision: String(revision) };
      return { revision: stored.revision };
    },
  });
  // The view's mount: show the cached document at once, then reconcile it.
  const open = (key = loadKey) => {
    const cached = cache.read(key);
    loaded = cached ? { ...cached, editorRevision: 1, loadKey: key } : null;
    if (cached) controller.setBaseline(cached.content, cached.revision);
    applyLoad(key);
    return loaded;
  };
  const writeOutsideTheEditor = (content: string) => {
    revision += 1;
    stored = { content, revision: String(revision) };
    return stored.revision;
  };
  return { controller, loaded: () => loaded, loads: () => loads, open, writeOutsideTheEditor };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("file renderer content loads", () => {
  test("reopening a document changed outside the editor shows the new content", () => {
    const { open, writeOutsideTheEditor } = createHarness();
    open();

    writeOutsideTheEditor("external body");

    expect(open()).toMatchObject({ content: "external body", editorRevision: 2 });
  });

  test("a change while the document is open repaints the editor", () => {
    const { controller, loaded, open, writeOutsideTheEditor } = createHarness();
    open();

    const revision = writeOutsideTheEditor("external body");
    controller.handleRefreshEvent({ revision });

    expect(loaded()).toMatchObject({ content: "external body", editorRevision: 2 });
  });

  test("a reload that returns the open document keeps the editor mounted", () => {
    const { controller, loaded, open } = createHarness();
    open();

    controller.handleRefreshEvent({});

    expect(loaded()).toMatchObject({ content: "original body", editorRevision: 1 });
  });

  test("a reload after the editor's own save keeps the editor mounted", async () => {
    const { controller, loaded, open } = createHarness();
    open();

    controller.handleChange("saved body");
    controller.flush();
    await settle();
    controller.handleRefreshEvent({});

    expect(controller.getBaseline()).toBe("saved body");
    expect(loaded()).toMatchObject({ content: "saved body", editorRevision: 1 });
  });

  test("a failed save keeps local edits until the retry releases the reload", async () => {
    const { controller, loaded, loads, open, writeOutsideTheEditor } = createHarness({ failSaves: 1 });
    open();

    controller.handleChange("local draft");
    controller.flush();
    await settle();
    expect(controller.getState().saveError).toBe("save failed");

    writeOutsideTheEditor("external body");
    controller.handleRefreshEvent({});
    expect(loads()).toBe(0);
    expect(loaded()).toMatchObject({ content: "original body", editorRevision: 1 });

    controller.retry();
    await settle();

    // The retry wins the write, so the released reload returns the draft the
    // editor already shows and leaves it mounted.
    expect(loads()).toBe(1);
    expect(loaded()).toMatchObject({ content: "local draft", editorRevision: 1 });
  });

  test("another document starts its own editor revision", () => {
    const { open } = createHarness();
    open();

    expect(open("planner.ticketContent:ticket-other")).toMatchObject({ editorRevision: 1 });
  });
});

describe("file content cache", () => {
  test("a retired project or account cannot warm a reopened document under another authority", () => {
    const scope = { runtimeId: "desktop", accountId: "first", extensionId: "notes" };
    const first = createScopedQueryClient(scope);
    const second = createScopedQueryClient(scope);
    try {
      const cache = getFileContentCache(first);
      cache.store("source", { content: "First runtime" }, { ...scope, projectId: "closed-project" });
      cache.store("other", { content: "Other project" }, { ...scope, projectId: "active-project" });
      expect(getFileContentCache(second).read("source")).toBeUndefined();
      first.clearScope({ projectId: "closed-project" });
      expect(cache.read("source")).toBeUndefined();
      expect(cache.read("other")?.content).toBe("Other project");
      first.setAuthority({ accountId: "second" });
      expect(cache.read("other")).toBeUndefined();
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  test("stores and reads the last loaded document per binding", () => {
    const cache = createFileContentCache();
    cache.store("cache-test:a", { content: "hello" });

    expect(cache.read("cache-test:a")).toEqual({ content: "hello" });
    expect(cache.read("cache-test:missing")).toBeUndefined();
  });

  test("evicts the oldest binding beyond the limit", () => {
    const cache = createFileContentCache();
    for (let index = 0; index < 31; index += 1) {
      cache.store(`cache-evict:${index}`, { content: String(index) });
    }

    expect(cache.read("cache-evict:0")).toBeUndefined();
    expect(cache.read("cache-evict:30")).toEqual({ content: "30" });
  });
});

describe("saveLoadedFile", () => {
  const changed = new CommandOutcomeError({
    ok: false,
    status: "error",
    reason: "The file changed since it was loaded.",
    error: { name: "StorageRevisionChangedError", message: "The file changed since it was loaded." },
  });
  const versions = (revision: string) => ({ outcome: { data: { fileStorageVersions: { note: revision } } } });
  const note = (content: string, revision: string) => attachFileStorageVersions({ content }, versions(revision));
  /** A stored note at its second revision. A save based on any other revision is refused. */
  const save = (current: string) => {
    const writes: unknown[] = [];
    const contribution = {
      load: async () => note(current, "2"),
      async save(_resource: unknown, content: string, _origin: unknown, loaded: unknown) {
        writes.push([content, fileStorageVersions(loaded)]);
        if (fileStorageVersions(loaded).note !== "2") throw changed;
        return attachFileStorageVersions({}, versions("3"));
      },
    } as unknown as RegisteredFileRendererContribution;
    const origin = { rendererId: "note", instanceId: "editor", operationId: "save" };
    return { writes, saved: saveLoadedFile(contribution, undefined, "New text", origin, note("Text", "1")) };
  };

  test("saves onto the current record when only its other fields changed", async () => {
    const { writes, saved } = save("Text");
    const { content } = await saved;
    expect(writes).toEqual([
      ["New text", { note: "1" }],
      ["New text", { note: "2" }],
    ]);
    expect(content?.content).toBe("New text");
    expect(fileStorageVersions(content)).toEqual({ note: "3" });
  });

  test("keeps the conflict when the text itself changed", async () => {
    const { writes, saved } = save("Text from someone else");
    expect(await saved.catch((error) => error)).toBe(changed);
    expect(writes).toHaveLength(1);
    expect(classifyApiWrite(changed)).toBe("rejected");
  });
});
