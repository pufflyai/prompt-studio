import { expect, test } from "bun:test";
import extension from "../extension";

test("Workspaces embeds the separate Files view without registering a second file browser", () => {
  expect(extension.views.some(({ id }) => id === "file-tree" || id === "file")).toBe(false);
  for (const id of ["folder", "workspace"]) {
    const body = extension.views.find((view) => view.id === id)?.body;
    if (body?.kind !== "tabs") throw new Error("Missing workspace tabs");
    expect(body.tabs[0].view).toEqual({ kind: "view", extensionId: "pstdio.files", id: "file" });
  }
});

test("saved Workspaces file commands forward the selection and resulting navigation to Files", async () => {
  const resource = { type: "workspace", id: "w" };
  const target = { kind: "page", page: { kind: "page", extensionId: "pstdio.files", id: "files" }, resource };
  const calls: unknown[] = [];
  const nav: unknown[] = [];
  const command = extension.commands.find((item) => item.id === "rename-entry")!;
  const params = { path: "old.md", name: "new.md" };
  await command.run(
    {
      resource,
      commands: {
        execute: async (...args: unknown[]) => {
          calls.push(args);
          return { ok: true, navigationRequests: [target] };
        },
      },
      navigation: { open: (value: unknown) => nav.push(value) },
    } as never,
    params as never,
  );
  expect(calls).toEqual([
    [
      { kind: "command", extensionId: "pstdio.files", id: "rename-entry" },
      { params, resource },
    ],
  ]);
  expect(nav).toEqual([target]);
});
