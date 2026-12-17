import { expect, test } from "bun:test";
import { createWorkbench, type WorkbenchModuleContext } from "@/workbench/public/index";
import { searchLinkResources } from "./resource-link-search";

test("finds a matching host resource beyond the first page", async () => {
  const ctx = createWorkbench();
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
  const ctx = createWorkbench();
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
  const ctx = createWorkbench();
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
  expect(next.size).toBe(0);
  expect(await search(true)).toHaveLength(63);
  expect(next.get("sessions")).toBe("next");
});
