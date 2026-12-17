import { expect, test } from "bun:test";
import { EventBus } from "../../sync/event-bus";
import type { ExtensionsRouteDeps } from "../deps";
import { createDesktopApi } from "./desktop";
import type { EnabledSource } from "./types";

test("rejects undeclared, spoofed, disabled and foreign extension requests", async () => {
  const input = { projectId: "p", extensionId: "tools.example" };
  const manifest = { pstdio: { desktopNotifications: false } };
  const source = {
    installedSource: { id: "source", extension_id: input.extensionId, manifest_json: manifest },
    instance: { id: "i" },
  } as unknown as EnabledSource;
  let enabled = [source];
  const bus = new EventBus();
  const deps = {
    eventBus: bus,
    extensionService: { listEnabledSourcesForProject: async () => enabled },
    extensionRuntimeCatalog: {
      get: async () => ({ runtime: { resourceKinds: [{ extensionId: input.extensionId, localId: "item" }] } }),
    },
  } as unknown as ExtensionsRouteDeps;
  const api = createDesktopApi(deps, input, source);
  const message = { title: "Ready", target: { type: "item", id: "42" }, dedupeKey: "one" };
  await expect(api.desktop(message)).rejects.toThrow("Declare");
  manifest.pstdio.desktopNotifications = true;
  await expect(api.desktop({ ...message, target: { type: "session", id: "s" } })).rejects.toThrow("owned");
  for (const unsafe of [
    { command: "run" },
    { url: "https://example.com" },
    { extensionId: "other" },
    { title: "line\nline" },
    { title: "a".repeat(101) },
    { target: { ...message.target, projectId: "other" } },
  ]) {
    await expect(api.desktop({ ...message, ...unsafe })).rejects.toThrow();
  }
  enabled = [];
  await expect(api.desktop(message)).rejects.toThrow("enabled");
  expect(bus.seq).toBe(0);
});
