import type { ModelBundle } from "./types";

/** Same finite navigation predicates; canonical public identity hydration is a separate host prerequisite. */
export const navigationMembershipDefinition: ModelBundle = {
  id: "navigation",
  version: 1,
  models: {
    ticket: {
      kinds: ["planner/ticket"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        shorthand: { type: "string", role: "key", path: ["shorthand"] },
        parent: { type: "string", role: "key", path: ["parentId"] },
        position: { type: "string", role: "key", path: ["position"] },
        archived: { type: "boolean", path: ["archived"] },
        active: {
          type: "boolean",
          derive: {
            kind: "condition",
            cases: [{ when: { field: "archived", op: "eq", value: true }, value: false }],
            otherwise: true,
          },
        },
        aliases: { type: "array", path: ["aliases"] },
        dependencies: {
          type: "array",
          path: ["dependsOn"],
          derive: { kind: "stringList", trim: true, exclude: ["[]"] },
        },
        title: {
          type: "string",
          path: ["content"],
          derive: { kind: "markdownTitle", fallbackPath: ["title"], empty: "Untitled" },
        },
        tags: { type: "object", path: ["tags"], derive: { kind: "selections", selectionPath: ["tagSelections"] } },
      },
    },
  },
  plans: {
    children: {
      model: "ticket",
      parameters: { parent: { type: "string" } },
      fields: ["logical"],
      where: {
        all: [
          { field: "active", op: "eq", value: true },
          { field: "parent", op: "eq", value: { parameter: "parent" } },
        ],
      },
      orderBy: [{ field: "position", direction: "asc" }],
    },
    dependents: {
      model: "ticket",
      parameters: { refs: { type: "strings" } },
      fields: ["logical", "title", "tags", "dependencies"],
      where: {
        all: [
          { field: "active", op: "eq", value: true },
          { field: "dependencies", op: "overlaps", value: { parameter: "refs" } },
        ],
      },
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { count: {} },
    },
    dependencies: {
      model: "ticket",
      parameters: { refs: { type: "strings" } },
      fields: ["logical", "title", "aliases"],
      where: {
        any: [
          { field: "logical", op: "in", value: { parameter: "refs" } },
          { field: "shorthand", op: "in", value: { parameter: "refs" } },
          { field: "aliases", op: "overlaps", value: { parameter: "refs" } },
        ],
      },
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { count: {} },
    },
    byLogicalIds: {
      model: "ticket",
      parameters: { ids: { type: "strings" } },
      fields: ["logical", "title"],
      where: { field: "logical", op: "in", value: { parameter: "ids" } },
      orderBy: [{ field: "position", direction: "asc" }],
    },
  },
};
