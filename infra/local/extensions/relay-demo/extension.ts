import { projectRecordId } from "@pstdio/sdk/data";
import {
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  type ExtensionContextBase,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";

async function readMessage({ storage, projectId }: ExtensionContextBase) {
  const message = await storage.records.get(projectRecordId(projectId, "message"));
  return typeof message?.value.value === "string" ? message.value.value : "";
}

async function saveMessage({ storage, projectId }: ExtensionContextBase, value: string) {
  const result = await storage.records.commit({
    operationId: storage.records.ids.create(),
    edits: [{ kind: "message", id: projectRecordId(projectId, "message"), replace: { value } }],
  });
  if (result.state === "refused") throw new Error("The message changed. Reload it and try again.");
}

const read = defineCommand({
  id: "read",
  title: "Read shared message",
  run: async (ctx) => ({ message: await readMessage(ctx) }),
});
const save = defineCommand({
  id: "save",
  title: "Save shared message",
  mutating: true,
  params: { message: params.text({ required: true }) },
  async run(ctx, { message }) {
    await saveMessage(ctx, message);
    return { message };
  },
});
const editor = defineView({
  id: "message",
  title: "Shared message",
  body: {
    kind: "controls",
    async query(ctx) {
      return {
        params: [{ id: "message", type: "text", name: "Shared message", defaultValue: "" }],
        values: { message: await readMessage(ctx) },
      };
    },
    async onValueChange(ctx, { value }) {
      await saveMessage(ctx, String(value));
    },
  },
});
const page = definePage({
  id: "relay",
  title: "Relay test",
  path: "relay",
  mode: workbenchModes.project,
  main: { kind: "view", view: editor.ref, cardinality: "one" },
  slots: [],
});
const navigation = defineNavigationItem({
  id: "relay",
  owner: workbenchModes.project,
  slot: "content",
  label: "Relay test",
  icon: "network",
  group: "",
  action: { kind: "page", page: page.ref },
});
export default defineExtension({
  storage: { kinds: { message: { upgrade: { prefix: "message" }, text: ["/value"] } } },
  commands: [read, save],
  views: [editor],
  pages: [page],
  navigationItems: [navigation],
});
