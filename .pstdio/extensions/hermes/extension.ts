import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { gateway } from "./src/gateway";
import { harness } from "./src/harness";
import { activityKind, onTicketChanged, supervisorCommands } from "./src/supervisor";

const supervisor = defineView({
  id: "supervisor",
  title: "Supervisor",
  body: {
    kind: "webview",
    entry: packageAsset("./src/view-entry.tsx", import.meta.url),
    capabilities: ["commands.query", "commands.execute", "navigation.open"],
  },
});
const page = definePage({
  id: "supervisor",
  path: "supervisor",
  title: "Supervisor",
  icon: "message-square",
  mode: workbenchModes.project,
  main: { kind: "view", view: supervisor.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export default defineExtension({
  connections: [gateway],
  harnesses: [harness],
  resourceKinds: [activityKind],
  commands: Object.values(supervisorCommands),
  hooks: [onTicketChanged],
  pages: [page],
  views: [supervisor],
  navigationItems: [
    defineNavigationItem({
      id: "supervisor",
      owner: workbenchModes.project,
      slot: "content",
      label: "Supervisor",
      icon: "message-square",
      when: { mode: workbenchModes.project },
      action: { kind: "page", page: page.ref },
    }),
  ],
});
