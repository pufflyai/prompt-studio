import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import type { createMemoryRecords } from "./memory-records";

export const noteModels = {
  id: "notes",
  version: 1,
  inputs: { locale: { type: "string", source: "parameter" } },
  models: {
    notes: {
      kinds: ["note"],
      fields: {
        id: { type: "string", role: "key", path: ["id"] },
        position: { type: "string", role: "key", path: ["position"] },
        status: { type: "string", role: "key", path: ["status"] },
        count: { type: "number", path: ["count"] },
        title: {
          type: "string",
          path: ["content"],
          derive: { kind: "markdownTitle", fallbackPath: ["title"], empty: "Untitled" },
        },
      },
    },
  },
  plans: {
    ordered: {
      model: "notes",
      fields: ["id", "title", "status", "count"],
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { totals: { metrics: { count: { operation: "sum", field: "count" } } } },
    },
    titles: {
      model: "notes",
      fields: ["id", "title"],
      orderBy: [{ field: "title", direction: "asc", localeParameter: "locale" }],
    },
  },
} satisfies RecordReadModelBundle;

export const noteOptions = (readModels: readonly RecordReadModelBundle[] = [noteModels]) => ({
  kinds: { note: { indexes: [{ equality: ["status"], orderBy: ["position"] }] }, status: {} },
  readModels,
});

export const seedNotes = (fixture: ReturnType<typeof createMemoryRecords>) =>
  fixture.records.commit({
    operationId: "seed-notes",
    edits: [
      { id: "one", kind: "note", replace: { id: "one", position: "a", status: "open", content: "# Beta", count: 2 } },
      { id: "two", kind: "note", replace: { id: "two", position: "b", status: "done", content: "# Alpha", count: 3 } },
    ],
  });

export const statusModels = () => {
  const definition: RecordReadModelBundle = structuredClone(noteModels);
  definition.inputs = { ...definition.inputs, statuses: { type: "array", source: { setting: "status.options" } } };
  definition.models.notes.fields = {
    ...definition.models.notes.fields,
    statusGroup: {
      type: "string",
      role: "key",
      derive: { kind: "enum", field: "status", optionsParameter: "statuses", mode: "group" },
    },
  };
  definition.plans.ordered.fields = ["id", "statusGroup"];
  definition.plans.ordered.summaries = { statuses: { groupBy: ["statusGroup"] } };
  return definition;
};
