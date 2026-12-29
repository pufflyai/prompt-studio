import { expect, test } from "bun:test";
import { defineCommand } from "./define-command";
import { qualifyRef } from "./qualify-ref";

test("qualifies provider refs and nested panels without changing local definitions", () => {
  const page = { kind: "page" as const, id: "notes" };
  const inspector = { kind: "page-slot" as const, page, id: "inspector" };
  expect(qualifyRef("acme.notes", page)).toEqual({ kind: "page", id: "notes", extensionId: "acme.notes" });
  expect(qualifyRef("acme.notes", inspector)).toEqual({
    kind: "page-slot",
    id: "inspector",
    page: { kind: "page", id: "notes", extensionId: "acme.notes" },
  });
  expect(page).toEqual({ kind: "page", id: "notes" });
  expect(inspector.page).toEqual(page);
});

test("qualifies command refs without copying command implementations", () => {
  const command = defineCommand({ id: "save", title: "Save", run: () => ({ saved: true }) });
  expect(qualifyRef("acme.notes", command.ref)).toEqual({ kind: "command", id: "save", extensionId: "acme.notes" });
});
