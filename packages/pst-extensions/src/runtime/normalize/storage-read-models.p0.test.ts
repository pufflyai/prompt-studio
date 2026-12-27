import { expect, test } from "bun:test";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import type { RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import { normalizeStorageDeclaration } from "./storage";

const bundle = () =>
  ({
    id: "tickets",
    version: 1,
    inputs: { workflow: { type: "object", source: { setting: "workflow.statuses" } } },
    models: {
      ticket: {
        kinds: ["ticket"],
        fields: { status: { type: "string", role: "key", path: ["statusId"] } },
      },
    },
    plans: {
      status: { model: "ticket", fields: ["status"], orderBy: [{ field: "status", direction: "asc" }] },
    },
  }) satisfies RecordReadModelBundle;

test("Records storage preserves independently owned finite read-model declarations", () => {
  const input = { kinds: { ticket: {} }, readModels: [bundle()] };
  const normalized = normalizeStorageDeclaration(input, recordsExtensionApi);
  expect(normalized).toEqual(input);
  input.readModels[0]!.models.ticket.fields.status.path[0] = "mutated-after-normalization";
  expect(normalized).not.toEqual(input);
  expect(() => normalizeStorageDeclaration({ kinds: { ticket: {} } }, recordsExtensionApi)).not.toThrow();
});

test("finite storage models reject invalid bundle identity and undeclared source kinds before runtime preparation", () => {
  for (const readModels of [
    {},
    [bundle(), bundle()],
    [{ ...bundle(), id: "" }],
    [{ ...bundle(), version: -1 }],
    [{ ...bundle(), models: { ticket: { ...bundle().models.ticket, kinds: ["missing"] } } }],
    [{ ...bundle(), models: { ticket: { ...bundle().models.ticket, kinds: ["other/ticket"] } } }],
  ])
    expect(() => normalizeStorageDeclaration({ kinds: { ticket: {} }, readModels }, recordsExtensionApi)).toThrow();
  expect(() => normalizeStorageDeclaration({ readModels: [bundle()] }, legacyExtensionApi)).toThrow();
});
