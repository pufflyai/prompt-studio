import { Controls } from "./components";
import { definePage, defineResourceKind, defineView, workbenchModes, workbenchPages } from "./index";

const ticket = defineResourceKind({ id: "ticket" });
const view = defineView({
  id: "ticket",
  title: "Ticket",
  body: { kind: "composed", render: () => <Controls query={async () => ({ values: {} })} /> },
});
const base = { id: "tickets", title: "Tickets", path: "tickets", mode: workbenchModes.project };
definePage({ ...base, view: view.ref });
definePage({
  ...base,
  parent: workbenchPages.start,
  resource: { kinds: [ticket.ref] },
  view: view.ref,
  tab: { query: () => ({ label: "Ticket" }) },
  reuseViewForResources: true,
});
// @ts-expect-error A page that shows a resource needs a parent destination.
definePage({ ...base, resource: { kinds: [ticket.ref] }, view: view.ref });
// @ts-expect-error The view replaces the page's main content.
definePage({ ...base, main: { kind: "view", view: view.ref, cardinality: "one" } });
const slots = { slots: [] };
// @ts-expect-error A page has no slots. Its view holds the tabs and panels.
definePage({ ...base, ...slots, view: view.ref });
// @ts-expect-error The mode owns the settings of its regions.
definePage({ ...base, view: view.ref, regionSettings: { main: { showHeader: false } } });
