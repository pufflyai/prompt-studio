import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { File, Include, Panel, Table } from "@pstdio/sdk/extensions/components";

const message = defineResourceKind({ id: "pigeon-message", label: "Message" });
const pageRef = { kind: "page" as const, id: "pigeon-message" };
const messages = [
  { id: "hello", subject: "Hello from Pigeon", content: "Your first message." },
  { id: "meeting", subject: "Friday meeting", content: "Meet at ten on Friday." },
];
const inbox = defineView({
  id: "pigeon-inbox",
  title: "Inbox",
  body: {
    kind: "composed",
    render: () => (
      <Table
        columns={[{ id: "subject", label: "Subject" }]}
        query={async () => ({
          rows: messages.map((item) => ({
            id: item.id,
            values: { subject: item.subject },
            resource: { type: message.id, id: item.id, label: item.subject },
          })),
        })}
        onRowActivate={(ctx, { row }) => {
          ctx.navigation.open({ kind: "page", page: pageRef, resource: row.resource });
        }}
      />
    ),
  },
});
// The inbox stays beside the open message, so people can go through several.
const reader = defineView({
  id: "pigeon-reader",
  title: "Message",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={inbox} />
        <Panel id="message" title="Message" icon="mail-open" side="right" defaultOpen>
          <File
            load={async (_ctx, { renderer }) => ({
              fileName: "message.md",
              content: `# ${renderer.resource!.label}\n\n${messages.find((item) => item.id === renderer.resource!.id)?.content ?? ""}`,
            })}
          />
        </Panel>
      </>
    ),
  },
});
export const pigeonPage = definePage({
  id: "pigeon",
  title: "Pigeon",
  path: "pigeon",
  mode: workbenchModes.project,
  view: inbox.ref,
});
const messagePage = definePage({
  id: pageRef.id,
  title: "Message",
  path: "pigeon/message",
  mode: workbenchModes.project,
  parent: pigeonPage.ref,
  resource: { kinds: [message.ref] },
  view: reader.ref,
});
export default defineExtension({
  resourceKinds: [message],
  views: [inbox, reader],
  pages: [pigeonPage, messagePage],
  navigationItems: [
    defineNavigationItem({
      id: "pigeon",
      label: "Pigeon",
      icon: "Mail",
      owner: workbenchModes.project,
      slot: "content",
      action: { kind: "page", page: pigeonPage.ref },
    }),
  ],
});
