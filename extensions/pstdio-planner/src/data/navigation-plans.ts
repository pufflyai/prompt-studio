import type { RecordReadModelBundle } from "@pstdio/sdk/extensions";
import { commandFields } from "./ticket-scope";

const base = { model: "tickets", fields: commandFields, orderBy: [{ field: "position", direction: "asc" }] } as const;
const active = { field: "isArchived", op: "eq", value: false } as const;
export const navigationPlans = {
  "sub-tickets": {
    ...base,
    parameters: { parent: { type: "string" } },
    where: { all: [active, { field: "parentId", op: "eq", value: { parameter: "parent" } }] },
  },
  "required-by": {
    ...base,
    parameters: { refs: { type: "strings" } },
    where: { all: [active, { field: "dependsOn", op: "overlaps", value: { parameter: "refs" } }] },
  },
  "depends-on": {
    ...base,
    parameters: { ids: { type: "strings" } },
    where: { field: "logical", op: "in", value: { parameter: "ids" } },
  },
} as const satisfies RecordReadModelBundle["plans"];
