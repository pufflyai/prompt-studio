import { expect, test } from "bun:test";
import extension from "../extension";

test("Workspaces installs without depending on external tab views", () => {
  expect(extension.views.some(({ id }) => id === "file-tree" || id === "file")).toBe(false);
  for (const { body } of extension.views) {
    if (body.kind === "tabs") expect(body.tabs.some(({ view }) => view.extensionId === "pstdio.files")).toBe(false);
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
