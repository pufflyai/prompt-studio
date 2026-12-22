import type { ModelBundle } from "./types";

export const localeProfileDefinition = (): ModelBundle => {
  const all = {
    model: "tickets",
    fields: ["logical", "title", "archived", "draft"],
    where: { field: "archived", op: "eq", value: false },
    orderBy: [
      { field: "title", direction: "asc", localeParameter: "viewerLocale" },
      { field: "position", direction: "asc" },
    ],
    summaries: { count: {}, digest: { fingerprint: ["logical"] } },
  } as const;
  return {
    id: "profile-tickets",
    version: 1,
    inputs: {
      viewerLocale: { type: "string", source: "parameter" },
      unrelated: { type: "string", source: "parameter", optional: true },
    },
    models: {
      tickets: {
        kinds: ["planner/ticket"],
        fields: {
          logical: { type: "string", role: "key", path: ["id"] },
          position: { type: "string", role: "key", path: ["position"] },
          archived: { type: "boolean", path: ["archived"] },
          draft: { type: "boolean", path: ["draft"] },
          title: { type: "string", path: ["title"] },
        },
      },
    },
    plans: {
      all,
      descending: { ...all, orderBy: [{ ...all.orderBy[0], direction: "desc" }, all.orderBy[1]] },
      ids: { ...all, fields: ["logical"], orderBy: [{ field: "position", direction: "asc" }] },
    },
  };
};

export const dateProfileDefinition = (): ModelBundle => ({
  id: "profile-dates",
  version: 1,
  inputs: { dateViewer: { type: "object", source: "parameter" } },
  models: {
    tickets: {
      kinds: ["planner/ticket"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        position: { type: "string", role: "key", path: ["position"] },
        createdAt: { type: "string", path: ["createdAt"] },
        day: {
          type: "number",
          derive: { kind: "date", field: "createdAt", viewerParameter: "dateViewer", part: "day" },
        },
        instant: {
          type: "number",
          derive: { kind: "date", field: "createdAt", viewerParameter: "dateViewer", part: "timestamp" },
        },
        text: {
          type: "string",
          derive: { kind: "date", field: "createdAt", viewerParameter: "dateViewer", part: "text" },
        },
      },
    },
  },
  plans: {
    ids: { model: "tickets", fields: ["logical"], orderBy: [{ field: "position", direction: "asc" }] },
    all: {
      model: "tickets",
      fields: ["logical", "day"],
      orderBy: [{ field: "day", direction: "asc" }],
      summaries: { total: { metrics: { first: { operation: "min", field: "instant" } } } },
    },
    text: { model: "tickets", fields: ["text"], orderBy: [{ field: "position", direction: "asc" }] },
    range: {
      model: "tickets",
      fields: ["logical", "instant"],
      parameters: { from: { type: "number" } },
      where: { field: "day", op: "gte", value: { parameter: "from" } },
      orderBy: [{ field: "instant", direction: "desc" }],
    },
  },
});
