import { afterEach, expect, test } from "bun:test";
import {
  clearCachedDashboardExtensionMetadata,
  emptyDashboardExtensionMetadata,
  setCachedDashboardExtensionMetadata,
} from "@/shared/extensions/workbench-extension-contributions";
import { createWorkbench, type WorkbenchModuleContext } from "@/workbench/public/index";
import { searchLinkResources } from "./resource-link-search";

const setup = () => {
  const ctx = createWorkbench();
  ctx.commands.registerCommand({ id: "viewer.command.inspect", label: "Inspect" }, { execute() {} });
  setCachedDashboardExtensionMetadata("project", {
    ...emptyDashboardExtensionMetadata,
    composition: {
      resourceOpeners: ["session", "workspace"].map((id) => ({
        resourceKind: { kind: "resource-kind", extensionId: "pstdio", id },
        opener: { kind: "command", extensionId: "viewer", id: "inspect" },
      })),
    },
  });
  return ctx;
};
afterEach(() => clearCachedDashboardExtensionMetadata("project"));

test("finds a matching host resource beyond the first page", async () => {
  const ctx = setup();
  ctx.resources.registerProvider({
    id: "workspaces",
    kind: "workspace",
    list: () =>
      Array.from({ length: 40 }, (_, index) => ({
        resource: { type: "workspace", id: String(index), label: `WS-${index}` },
      })),
  });
  const items = await searchLinkResources(ctx as WorkbenchModuleContext, "project", "WS-39");
  expect(items.map((item) => item.resource.id)).toEqual(["39"]);
});

test("omits discovery results from unavailable owners and undeclared host kinds", async () => {
  const ctx = setup();
  ctx.commandPaletteResources.registerProvider({
    id: "notes",
    title: "Notes",
    query: async () => [
      {
        id: "disabled",
        label: "Disabled",
        resource: { type: "note", id: "one", extensionId: "disabled" },
        activate() {},
      },
      {
        id: "unknown",
        label: "Unknown",
        resource: { type: "unknown", id: "two", extensionId: "pstdio" },
        activate() {},
      },
    ],
  });
  expect(await searchLinkResources(ctx as WorkbenchModuleContext, "project", "")).toEqual([]);
});

test("the picker caps each kind without continuing, but typed references can check every match", async () => {
  const ctx = setup();
  ctx.resources.registerProvider({
    id: "workspaces",
    kind: "workspace",
    list: () => Array.from({ length: 35 }, (_, i) => ({ resource: { type: "workspace", id: String(i) } })),
  });
  ctx.commandPaletteResources.registerProvider({
    id: "sessions",
    title: "Sessions",
    query: async ({ page }) => {
      page?.next.set("sessions", "next");
      return Array.from({ length: 28 }, (_, i) => ({
        id: String(i),
        label: `Session ${i}`,
        description: "Latest reply",
        indicator: { icon: "circle-check", color: "green.500", label: "Completed" },
        resource: { type: "session", id: String(i) },
        activate() {},
      }));
    },
  });
  const next = new Map<string, string>();
  const search = (requireComplete: boolean) =>
    searchLinkResources(ctx as WorkbenchModuleContext, "project", "", undefined, { next, requireComplete });
  const visible = await search(false);
  expect(visible.filter((item) => item.resource.type === "workspace")).toHaveLength(20);
  expect(visible.filter((item) => item.resource.type === "session")).toHaveLength(20);
  expect(visible.find((item) => item.resource.type === "session")).toMatchObject({
    group: "Sessions",
    description: "Latest reply",
    indicator: { icon: "circle-check", color: "green.500", label: "Completed" },
  });
  expect(next.size).toBe(0);
  expect(await search(true)).toHaveLength(63);
  expect(next.get("sessions")).toBe("next");
});

test("a palette destination without a durable resource opener is not a mention", async () => {
  const ctx = setup();
  ctx.resources.registerProvider({
    id: "pages",
    kind: "project",
    list: () => [
      { resource: { type: "project", id: "other" } },
      { resource: { type: "project", id: "project" } },
      { resource: { type: "workspace", id: "folder", metadata: { workspaceFilePath: "README.md" } } },
    ],
  });
  expect(await searchLinkResources(ctx as WorkbenchModuleContext, "project", "")).toEqual([]);
});

test("the picker presents external status without storing a transient icon in the link", async () => {
  const ctx = setup();
  const target = { kind: "href" as const, href: "https://example.org/build" };
  const indicator = { icon: "circle-x", color: "fg.error", label: "Failed" };
  ctx.commandPaletteResources.registerProvider({
    id: "builds",
    title: "Builds",
    query: async () => [
      {
        id: "42",
        label: "Build 42",
        resource: { type: "workspace", extensionId: "pstdio", id: "42", icon: "workflow" },
        target,
        indicator,
        activate() {},
      },
    ],
  });
  const [item] = await searchLinkResources(ctx as WorkbenchModuleContext, "project", "42");
  expect(item).toMatchObject({ target, indicator, description: "Builds · Failed", resource: { icon: "workflow" } });
  await ctx.dispose();
});
