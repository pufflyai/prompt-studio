import { Action, Controls, File, Table } from "./components";
import { defineMode, definePage } from "./define-contribution";
import type { GuestHost } from "./define-extension-view";
import { defineView } from "./define-view";

defineView({
  id: "invalid-controls",
  title: "Controls",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        // @ts-expect-error Number controls require a numeric default value.
        query={() => ({ params: [{ id: "count", name: "Count", type: "number", defaultValue: "two" }] })}
      />
    ),
  },
});
defineView({
  id: "old-kind",
  title: "Board",
  // @ts-expect-error A board is a component of a composed view, not a kind of view.
  body: { kind: "kanban", query: () => ({ rows: [] }) },
});

definePage({
  id: "typo",
  title: "Typo",
  path: "typo",
  mode: { kind: "mode", id: "review" },
  main: { kind: "panels", empty: { kind: "view", id: "empty" } },
  slots: [
    {
      id: "inspector",
      region: "side",
      item: { kind: "view", view: { kind: "view", id: "inspector" }, presence: "open" },
      // @ts-expect-error The supported option is mountStrategy.
      mountStrategyy: "keep-alive",
    },
  ],
});

defineMode({
  id: "typo-mode",
  label: "Review",
  regions: ["main"],
  // @ts-expect-error Chrome region names must match the declared contract.
  chrome: { sidenav: false, sidenavv: false },
});

declare const host: GuestHost;
// @ts-expect-error Navigation requires a typed target, not a path string.
host.call("navigation.open", { target: "/notes" });
// @ts-expect-error Unknown host capabilities are not part of the bridge contract.
host.call("navigation.teleport", {});
// @ts-expect-error Callers cannot choose a host capability's result type.
host.call<number>("preferences.get", { name: "count" });

import type { ControlValue, JsonValue } from "./index";
import { defineCommand, eventRef, params } from "./index";

const changed = eventRef<{ id: string }>({ extensionId: "acme.notes", id: "notes.changed" });
defineView({
  id: "typed-events",
  title: "Notes",
  body: { kind: "composed", render: () => <File refreshEvents={[changed]} load={() => ({ content: "" })} /> },
});
export const serializableControlValue = (value: ControlValue): JsonValue => value;

const deleteRow = defineCommand({
  id: "delete-row",
  title: "Delete row",
  params: { rowId: params.text({ required: true }) },
  run: (_ctx, input) => ({ id: input.rowId }),
});
defineView({
  id: "typed-row-actions",
  title: "Rows",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table query={() => ({ rows: [] })} onRowActivate={() => {}} />
        <Action subject="row" command={deleteRow.ref} destructive />
        {/* @ts-expect-error A misspelled callback is not part of the table. */}
        <Table query={() => ({ rows: [] })} onRowActivte={() => {}} />
        {/* @ts-expect-error Row actions are Action components. */}
        <Table query={() => ({ rows: [] })} rowActions={[]} />
        <Action subject="view" command={deleteRow.ref} when={{ metadata: { status: "open", archived: false } }} />
        {/* @ts-expect-error Conditions compare one plain value per key. */}
        <Action subject="view" command={deleteRow.ref} when={{ metadata: { status: ["open", "review"] } }} />
        {/* @ts-expect-error Conditions compare one plain value per key. */}
        <Action subject="view" command={deleteRow.ref} disabledWhen={{ metadata: { status: { id: "open" } } }} />
      </>
    ),
  },
});
