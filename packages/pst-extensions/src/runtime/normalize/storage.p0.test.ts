import { expect, test } from "bun:test";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { normalizeStorageDeclaration } from "./storage";

test("storage declarations normalize plain log names and preserve only explicit text fields", () => {
  expect(
    normalizeStorageDeclaration(
      {
        records: { text: [{ prefix: "card:", fields: ["/description"] }] },
        logs: ["comments", { name: "runs", writer: "device", keep: { days: 30 } }],
      },
      legacyExtensionApi,
    ),
  ).toEqual({
    records: { text: [{ prefix: "card:", fields: ["/description"] }] },
    logs: [
      { name: "comments", writer: "project" },
      { name: "runs", writer: "device", keep: { days: 30 } },
    ],
  });
});
test("storage declarations reject duplicate logs, invalid retention and implicit text declarations", () => {
  for (const input of [
    { logs: ["runs", { name: "runs" }] },
    { logs: [{ name: "runs", keep: { days: 0 } }] },
    { records: { text: [{ prefix: "card:", fields: ["description"] }] } },
    { records: { multiline: true } },
  ])
    expect(() => normalizeStorageDeclaration(input, legacyExtensionApi)).toThrow();
});

test("the Records API admits only owner-relative kind declarations", () => {
  const declaration = {
    kinds: {
      notes: { upgrade: { collection: "examples:notes" } },
      card: {
        indexes: [{ equality: ["status"], orderBy: ["position"] }],
        text: ["/description"],
        refs: "links",
        upgrade: { prefix: "card:" },
      },
    },
  };
  expect(normalizeStorageDeclaration(declaration, recordsExtensionApi)).toEqual(declaration);
  for (const invalid of [
    { logs: ["runs"] },
    { kinds: {}, records: {} },
    { kinds: { "other/card": {} } },
    { kinds: { card: { indexes: [{ equality: ["status"], orderBy: ["status"] }] } } },
    { kinds: { card: { text: ["description"] } } },
    { kinds: { card: { upgrade: { prefix: "card:", kv: true } } } },
    { kinds: { card: { upgrade: { collection: "" } } } },
    { kinds: { card: { upgrade: { collection: "examples:notes", prefix: "card:" } } } },
    {
      kinds: {
        card: { upgrade: { collection: "examples:notes" } },
        note: { upgrade: { collection: "examples:notes" } },
      },
    },
  ])
    expect(() => normalizeStorageDeclaration(invalid, recordsExtensionApi)).toThrow();
  expect(() => normalizeStorageDeclaration(declaration, legacyExtensionApi)).toThrow();
  expect(normalizeStorageDeclaration(declaration)).toEqual(declaration);
  expect(() => normalizeStorageDeclaration({ logs: ["runs"] })).toThrow();
});
