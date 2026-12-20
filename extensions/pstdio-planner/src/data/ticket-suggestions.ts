import type { RecordReadModelBundle } from "@pstdio/sdk/extensions";
import { field, literal, op, parameter } from "./board-filter";
import { ticketColumnModel, ticketOrderModel } from "./ticket-order-model";

const { nativeTitle, importedTitle, title, parentId, isArchived } = ticketOrderModel.models.tickets.fields;
const common = ticketColumnModel.models.tickets;
export const suggestionFields = ["logical", "title", "parentId"];
const active = { field: "isArchived", op: "eq", value: false } as const;
const position = { field: "position", direction: "asc" } as const;
const recent = { field: "updatedInstant", direction: "desc" } as const;
const base = { model: "tickets", fields: suggestionFields } as const;
export const suggestionModel = {
  id: "ticket-suggestions",
  version: 1,
  inputs: { ids: { type: "object", source: "parameter" }, term: { type: "string", source: "parameter" } },
  models: {
    tickets: {
      ...common,
      fields: {
        ...common.fields,
        nativeTitle,
        importedTitle,
        title,
        parentId,
        isArchived,
        changed: { type: "number", path: ["updatedAt"], derive: { kind: "timestamp" } },
        importedChanged: { type: "number", path: ["value", "updatedAt"], derive: { kind: "timestamp" } },
        updatedInstant: {
          type: "number",
          derive: {
            kind: "expression",
            expression: op("if", op("missing", field("importedId")), field("changed"), field("importedChanged")),
          },
        },
        exact: {
          type: "boolean",
          derive: {
            kind: "expression",
            expression: op("eq", { get: parameter("ids"), key: field("logical") }, literal(true)),
          },
        },
        candidate: {
          type: "boolean",
          derive: {
            kind: "expression",
            expression: op("or", field("exact"), op("textContains", field("title"), parameter("term"))),
          },
        },
      },
    },
  },
  plans: {
    recent: { ...base, where: active, orderBy: [recent, position] },
    matches: {
      ...base,
      where: { all: [active, { field: "candidate", op: "eq", value: true }] },
      orderBy: [{ field: "exact", direction: "desc" }, position],
    },
  },
} as const satisfies RecordReadModelBundle;
