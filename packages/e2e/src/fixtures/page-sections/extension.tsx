import {
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Action, Include, Kanban, Live, Tab, Tabs, Tree } from "@pstdio/sdk/extensions/components";

const refresh = defineCommand({ id: "refresh", title: "Refresh depot", run: () => "refreshed" });
const plan = defineCommand({ id: "plan", title: "Plan route", run: () => "planned" });
const routes = defineView({
  id: "routes",
  title: "Routes",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        body={() => [
          { id: "routes", label: "Today", collapsible: false, nodes: [{ id: "north", label: "North route" }] },
        ]}
      />
    ),
  },
});
const depot = defineView({
  id: "depot",
  title: "Depot",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Tabs>
          <Tab id="parcels" title="Parcels">
            <Live>{() => <Action command={refresh.ref} label="Count 2 parcels" />}</Live>
            <Kanban
              defaultSettings={{ viewMode: "list" }}
              query={() => ({
                rows: ["Blue parcel", "Red parcel"].map((title) => ({ id: title, title, attributes: {} })),
              })}
            />
          </Tab>
          <Tab id="routes" title="Routes">
            <Include view={routes} />
            <Action subject="view" command={plan.ref} />
          </Tab>
        </Tabs>
        <Action subject="view" command={refresh.ref} />
      </>
    ),
  },
});
const carriers = defineView({
  id: "carriers",
  title: "Carriers",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        body={() => [
          { id: "carriers", label: "Active", collapsible: false, nodes: [{ id: "bike", label: "Bike courier" }] },
        ]}
      />
    ),
  },
});
const pages = [depot, carriers].map((view) =>
  definePage({ id: view.id, title: view.title, path: view.id, mode: workbenchModes.project, view: view.ref }),
);
export default defineExtension({
  commands: [refresh, plan],
  views: [depot, routes, carriers],
  pages,
  navigationItems: pages.map((page) =>
    defineNavigationItem({
      id: page.id,
      label: page.title,
      icon: "Package",
      owner: workbenchModes.project,
      action: { kind: "page", page: page.ref },
    }),
  ),
});
