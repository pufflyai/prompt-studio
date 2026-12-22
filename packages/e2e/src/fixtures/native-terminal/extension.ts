import {
  type CommandContext,
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  type TerminalViewBody,
  workbenchModes,
} from "@pstdio/sdk/extensions";

const name = "opens.txt";
const readOpens = async (files: CommandContext["storage"]["files"]) => {
  const file = (await files.list()).find((entry) => entry.name === name);
  const opens = file ? Number(new TextDecoder().decode(await files.getBytes(file.id))) : 0;
  return { file, opens };
};

const body: TerminalViewBody = {
  kind: "terminal",
  async session(ctx) {
    const files = ctx.storage.files;
    const { file, opens } = await readOpens(files);
    const input = { name, data: new TextEncoder().encode(String(opens + 1)) };
    if (file && "update" in files && typeof files.update === "function") await files.update(file.id, input);
    else {
      await files.put(input);
      if (file) await files.delete(file.id);
    }
    return { workspaceId: ctx.workspaceId, env: { PSTDIO_NATIVE_VIEW: "public-fixture" } };
  },
};
const terminal = defineView({ id: "shell", title: "Public shell", body });
const landing = defineView({
  id: "landing",
  title: "Native console",
  body: { kind: "controls", query: () => ({ params: [] }) },
});
const page = definePage({
  id: "console",
  title: "Native console",
  path: "console",
  mode: workbenchModes.project,
  main: { kind: "view", view: landing.ref, cardinality: "one" },
  slots: [
    {
      id: "shell",
      region: "secondary",
      item: { kind: "view", view: terminal.ref, presence: "closed" },
      mountStrategy: "keep-mounted",
    },
  ],
});
const open = defineCommand({
  id: "open",
  title: "Open public shell",
  run(ctx) {
    ctx.navigation.open({ kind: "panel", panel: page.panels.shell! });
    return { opened: true };
  },
});
const status = defineCommand({
  id: "status",
  title: "Read console status",
  run: async (ctx) => ({ opens: (await readOpens(ctx.storage.files)).opens }),
});
export default defineExtension({
  views: [terminal, landing],
  pages: [page],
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
