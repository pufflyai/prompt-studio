import { expect, test } from "bun:test";
import type { LegacyExtensionStorageApi } from "pstdio-api-contracts/extension-host";
import type { ExtensionAccountApi } from "pstdio-api-contracts/extension-kernel";
import { makeRunner } from "../runner/runner.test-fixture";
import { extensionContextSurface } from "./context-surface";
import { uncoveredContextFunctions } from "./context-surface-coverage";
import { collectSurfaceValues, createSurfaceFacade, resolveSurfaceCall } from "./surface";

test("the process-mode ctx surface accounts for every ctx function", async () => {
  let captured: { projectId: string } | undefined;
  const runner = makeRunner({
    commands: [
      {
        id: "capture",
        ref: { kind: "command", id: "capture" },
        title: "Capture",
        run: (ctx) => {
          captured = ctx;
        },
      },
    ],
  });
  await runner.execute({ commandId: "pstdio.lab.command.capture", projectId: "p1", source: "cli" });
  expect(uncoveredContextFunctions(captured!)).toEqual([]);
});

test("surface coverage reports an unexpectedly failed factory and an undescribed member", () => {
  const ctx = {
    projectId: "p1",
    storage: {
      collection: () => {
        throw new Error("Unexpected factory failure");
      },
      extra: () => {},
    },
  };
  expect(uncoveredContextFunctions(ctx)).toEqual(["storage.collection", "storage.extra"]);
});

test("private storage capability and calls survive the backend scope boundary", async () => {
  let text: string | undefined;
  const privateData = {
    version: 1 as const,
    read: async () => text,
    write: async (_key: string, value: string) => {
      text = value;
    },
    delete: async () => {
      text = undefined;
    },
  };
  const host = { projectId: "project", storage: { private: privateData, scope: () => ({ private: privateData }) } };
  const surface = extensionContextSurface(host);
  const context = createSurfaceFacade(surface, collectSurfaceValues(host, surface), {
    signal: new AbortController().signal,
    call: async (path, args) => resolveSurfaceCall(host, surface, path, args, "async"),
    notify: () => {},
  }) as { storage: LegacyExtensionStorageApi };
  expect(context.storage.private?.version).toBe(1);
  const scoped = context.storage.scope({
    type: "resource",
    resource: { extensionId: "example.private", type: "note", id: "note" },
  });
  expect(scoped.private?.version).toBe(1);
  await scoped.private!.write("opaque", "synthetic private text");
  expect(await context.storage.private!.read("opaque")).toBe("synthetic private text");
  await context.storage.private!.delete("opaque");
  expect(await scoped.private!.read("opaque")).toBeUndefined();
});

test("the process context omits private operations that the host does not provide", () => {
  const host = {
    projectId: "project",
    storage: { scope: () => ({}) },
    account: { projectPrivacy: { status: async () => ({ sealed: false, decisionRequired: false, entries: [] }) } },
  };
  const surface = extensionContextSurface(host);
  const context = createSurfaceFacade(surface, collectSurfaceValues(host, surface), {
    signal: new AbortController().signal,
    call: async () => {},
    notify: () => {},
  }) as { storage: LegacyExtensionStorageApi; account: ExtensionAccountApi };
  const scoped = context.storage.scope({
    type: "resource",
    resource: { extensionId: "example.private", type: "note", id: "note" },
  });
  expect(context.storage.private).toBeUndefined();
  expect(scoped.private).toBeUndefined();
  expect(context.account.projectPrivacy?.delete).toBeUndefined();
});
