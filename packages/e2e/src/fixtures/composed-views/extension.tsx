import {
  defineCommand,
  defineExtension,
  definePage,
  defineResourceKind,
  defineStatusBarItem,
  defineView,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { Action, Kanban, Live, Panel, Spacer, Tree } from "@pstdio/sdk/extensions/components";

const add = defineCommand({ id: "add", title: "Add parcel", run: () => "added" });
const track = defineCommand({ id: "track", title: "Track parcels", run: () => "tracked" });
const stamp = defineCommand({ id: "stamp", title: "Stamp parcel", run: (ctx) => ctx.resource?.id });
const parcel = defineResourceKind({
  id: "parcel",
  label: "Parcel",
  actions: [
    { command: stamp.ref, when: { metadata: { stamped: false } } },
    { command: track.ref, label: "Unstamp parcel", when: { metadata: { stamped: true } } },
  ],
});
const parcels = defineView({
  id: "parcels",
  title: "Parcels",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Kanban
          defaultSettings={{ viewMode: "list" }}
          query={() => ({
            rows: [
              {
                id: "one",
                title: "Blue parcel",
                attributes: {},
                resource: { type: parcel.id, id: "one", label: "Blue parcel", metadata: { stamped: false } },
              },
            ],
          })}
        >
          <Kanban.Toolbar>
            <Kanban.Filters />
            <Spacer />
            <Action subject="view" command={add.ref} variant="primary" />
            <Kanban.Views />
          </Kanban.Toolbar>
          <Kanban.Content />
          <Kanban.Dialog />
        </Kanban>
        <Action subject="view" command={track.ref} />
        <Panel id="routes" title="Routes" icon="Map" side="right">
          <Tree
            body={() => [
              { id: "routes", label: "Routes", collapsible: false, nodes: [{ id: "north", label: "North route" }] },
            ]}
          />
        </Panel>
      </>
    ),
  },
});
const recent = defineView({
  id: "recent",
  title: "Recent parcels",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Live>{() => <Action command={add.ref} label="Send a parcel" icon="Plus" />}</Live>
        <Tree
          body={() => [
            { id: "recent", label: "Today", collapsible: false, nodes: [{ id: "red", label: "Red parcel" }] },
          ]}
        />
      </>
    ),
  },
});
const page = definePage({
  id: "parcels",
  title: "Parcels",
  path: "parcels",
  mode: workbenchModes.project,
  main: { kind: "view", view: parcels.ref, cardinality: "one" },
  slots: [],
});
export default defineExtension({
  commands: [add, track, stamp],
  resourceKinds: [parcel],
  views: [parcels, recent],
  pages: [page],
  statusBarItems: [
    defineStatusBarItem({
      id: "recent",
      label: "Parcels today",
      icon: "Package",
      popover: recent.ref,
      slot: workbenchSlots.statusBarTrailing,
    }),
  ],
});
