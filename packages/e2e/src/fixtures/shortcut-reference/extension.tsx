import {
  defineCommand,
  defineExtension,
  defineKeybinding,
  defineNavigationItem,
  definePage,
  definePlacement,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Action, Kanban, Table } from "@pstdio/sdk/extensions/components";

const command = defineCommand({
  id: "greet",
  title: "Shortcut greeting",
  palette: [{}],
  run() {
    return "Hello";
  },
});
const unassigned = defineCommand({ id: "unassigned", title: "Unassigned greeting", palette: [{}], run() {} });
const archive = defineCommand({ id: "archive", title: "Archive shortcut record", run() {} });
const board = defineView({
  id: "board",
  title: "Shortcut board",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Kanban query={() => ({ rows: [] })} />
        <Action subject="row" command={archive.ref} />
      </>
    ),
  },
});
const view = defineView({
  id: "reference",
  title: "Shortcut reference page",
  body: { kind: "composed", render: () => <Table columns={[]} query={() => ({ rows: [] })} /> },
});
const inspector = defineView({
  id: "inspector",
  title: "Shortcut inspector",
  body: { kind: "composed", render: () => <Table columns={[]} query={() => ({ rows: [] })} /> },
});
const page = definePage({
  id: "reference",
  title: "Shortcut reference page",
  path: "reference",
  mode: workbenchModes.project,
  view: view.ref,
});
const inspectorPanel = definePlacement({
  id: "inspector",
  mode: workbenchModes.project,
  region: "side",
  item: { kind: "view", view: inspector.ref, presence: "closed" },
});
export default defineExtension({
  commands: [command, unassigned, archive],
  views: [view, inspector, board],
  pages: [page],
  placements: [inspectorPanel],
  navigationItems: [
    defineNavigationItem({
      id: "reference",
      label: "Open shortcut destination",
      owner: workbenchModes.project,
      action: { kind: "page", page: page.ref },
    }),
  ],
  keybindings: [
    defineKeybinding({ id: "go-collision", layer: "go", key: "K", action: { kind: "page", page: page.ref } }),
    defineKeybinding({
      id: "greet",
      key: "alt+shift+g",
      action: { kind: "command", target: { command: command.ref } },
    }),
    defineKeybinding({ id: "page", key: "alt+shift+j", action: { kind: "page", page: page.ref } }),
    defineKeybinding({ id: "panel", key: "alt+shift+q", action: { kind: "panel", panel: inspectorPanel.ref } }),
    defineKeybinding({
      id: "compound",
      key: "alt+shift+y",
      action: {
        kind: "compound",
        targets: [
          { kind: "page", page: page.ref },
          { kind: "panel", panel: inspectorPanel.ref },
        ],
      },
    }),
    defineKeybinding({
      id: "href",
      key: "alt+shift+z",
      action: { kind: "href", href: "https://example.com/shortcuts" },
    }),
  ],
});
