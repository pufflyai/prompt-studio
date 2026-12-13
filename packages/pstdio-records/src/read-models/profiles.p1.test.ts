import { expect, test } from "bun:test";
import { formatViewDate } from "pstdio-sync-contracts";
import { profileFixture } from "./profiles.fixture";
import type { ModelBundle } from "./types";

const baseFields = {
  logical: { type: "string", role: "key", path: ["id"] },
  position: { type: "string", role: "key", path: ["position"] },
} as const;

test("declared Markdown titles preserve the actual content and fallback branches in private files", async () => {
  const definition: ModelBundle = {
    id: "titles",
    version: 1,
    models: {
      tickets: {
        kinds: ["planner/ticket"],
        fields: {
          ...baseFields,
          title: {
            type: "string",
            path: ["content"],
            derive: { kind: "markdownTitle", fallbackPath: ["title"], empty: "Untitled" },
          },
        },
      },
    },
    plans: {
      all: { model: "tickets", fields: ["logical", "title"], orderBy: [{ field: "position", direction: "asc" }] },
    },
  };
  const f = await profileFixture(definition, [
    { id: "markdown", position: "a", content: "# **First** title\nbody", title: "Unused" },
    { id: "empty", position: "b", content: "", title: "" },
    { id: "fenced", position: "c", content: "```ts\ncode\n```", title: "Unused fallback" },
    { id: "null", position: "d", title: null },
  ]);
  try {
    const selected = await f.select();
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.fields.title)).toEqual([
      "First title",
      "",
      "Untitled",
      null,
    ]);
    await selected.close();
  } finally {
    await f.close();
  }
});

test("declared viewer-locale title order uses natural equivalence and the existing explicit ties", async () => {
  const definition: ModelBundle = {
    id: "locale-order",
    version: 1,
    inputs: { viewerLocale: { type: "string", source: "parameter" } },
    models: {
      tickets: { kinds: ["planner/ticket"], fields: { ...baseFields, title: { type: "string", path: ["title"] } } },
    },
    plans: {
      all: {
        model: "tickets",
        fields: ["logical", "title"],
        orderBy: [
          { field: "title", direction: "asc", localeParameter: "viewerLocale" },
          { field: "position", direction: "asc" },
        ],
      },
    },
  };
  const f = await profileFixture(
    definition,
    [
      { id: "ten", title: "Ticket10", position: "a" },
      { id: "two", title: "Ticket2", position: "b" },
      { id: "equivalent-later", title: "Tícket2", position: "c" },
      { id: "missing", position: "d" },
    ],
    { viewerLocale: "en" },
  );
  try {
    const selected = await f.select();
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "two",
      "equivalent-later",
      "ten",
      "missing",
    ]);
    await selected.close();
  } finally {
    await f.close();
  }
});

test("declared viewer dates project the actual formatter's day, instant and text values", async () => {
  const viewer = { locale: "en-GB", timeZone: "America/New_York" };
  const definition: ModelBundle = {
    id: "viewer-dates",
    version: 1,
    inputs: { dateViewer: { type: "object", source: "parameter" } },
    models: {
      tickets: {
        kinds: ["planner/ticket"],
        fields: {
          ...baseFields,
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
      all: {
        model: "tickets",
        fields: ["logical", "day", "instant", "text"],
        orderBy: [{ field: "day", direction: "asc" }],
      },
    },
  };
  const dates = ["2026-03-08", "2026-03-09T01:00:00Z"];
  const f = await profileFixture(
    definition,
    dates.map((createdAt, i) => ({ id: String(i), position: String(i), createdAt })),
    { dateViewer: viewer },
  );
  try {
    const selected = await f.select();
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.fields)).toEqual(
      dates.map((value, i) => ({
        logical: String(i),
        day: formatViewDate(value, { ...viewer, part: "day" })!,
        instant: formatViewDate(value, { ...viewer, part: "timestamp" })!,
        text: formatViewDate(value, { ...viewer, part: "text" })!,
      })),
    );
    await selected.close();
  } finally {
    await f.close();
  }
});
