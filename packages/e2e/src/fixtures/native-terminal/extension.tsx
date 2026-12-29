import {
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  definePlacement,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Controls, Terminal } from "@pstdio/sdk/extensions/components";

const terminal = defineView({
  id: "shell",
  title: "Public shell",
  body: {
    kind: "composed",
    render: () => (
      <Terminal
        session={async (ctx) => {
          const count = (await ctx.storage.get<number>("opens")) ?? 0;
          await ctx.storage.set("opens", count + 1);
          return { workspaceId: ctx.workspaceId, env: { PSTDIO_NATIVE_VIEW: "public-fixture" } };
        }}
      />
    ),
  },
});
const landing = defineView({
  id: "landing",
  title: "Native console",
  body: { kind: "composed", render: () => <Controls query={() => ({ params: [] })} /> },
});
const page = definePage({
  id: "console",
  title: "Native console",
  path: "console",
  mode: workbenchModes.project,
  view: landing.ref,
});
const shellPanel = definePlacement({
  id: "shell",
  mode: workbenchModes.project,
  region: "secondary",
  item: { kind: "view", view: terminal.ref, presence: "closed" },
  mountStrategy: "keep-mounted",
});
const open = defineCommand({
  id: "open",
  title: "Open public shell",
  run(ctx) {
    ctx.navigation.open({ kind: "panel", panel: shellPanel.ref });
    return { opened: true };
  },
});
const status = defineCommand({
  id: "status",
  title: "Read console status",
  run: async (ctx) => ({ opens: (await ctx.storage.get<number>("opens")) ?? 0 }),
});
export default defineExtension({
  views: [terminal, landing],
  pages: [page],
  placements: [shellPanel],
  commands: [open, status],
  navigationItems: [
    defineNavigationItem({
      id: "open",
      label: "Open public shell",
      owner: workbenchModes.project,
      action: { kind: "command", target: { command: open.ref } },
    }),
  ],
});
