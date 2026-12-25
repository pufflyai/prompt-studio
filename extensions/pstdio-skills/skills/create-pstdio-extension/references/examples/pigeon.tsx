import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { composeView, defineComponentView } from "@pstdio/sdk/extensions/components";

const message = defineResourceKind({ id: "pigeon-message", label: "Message" });
const pageRef = { kind: "page" as const, id: "pigeon-message" };
const messages = [
  { id: "hello", subject: "Hello from Pigeon", content: "Your first message." },
  { id: "meeting", subject: "Friday meeting", content: "Meet at ten on Friday." },
];
const inbox = defineComponentView({
  id: "pigeon-inbox",
  title: "Inbox",
  presentation: composeView("dataTable", ({ toolbar, content, pagination }) => (
    <>
      {toolbar}
      {content}
      {pagination}
    </>
  )),
  source: {
    columns: [{ id: "subject", label: "Subject" }],
    query: async () => ({
      rows: messages.map((item) => ({
        id: item.id,
        values: { subject: item.subject },
        resource: { type: message.id, id: item.id, label: item.subject },
      })),
    }),
    onRowActivate: (ctx, { row }) => {
      ctx.navigation.open({ kind: "page", page: pageRef, resource: row.resource });
    },
  },
});
const reader = defineComponentView({
  id: "pigeon-reader",
  title: "Message reader",
  presentation: composeView("file", ({ header, editor }) => (
    <>
      {header}
      {editor}
    </>
  )),
  source: {
    load: async (_ctx, { renderer }) => ({
      fileName: "message.md",
      content: `# ${renderer.resource!.label}\n\n${messages.find((item) => item.id === renderer.resource!.id)?.content ?? ""}`,
    }),
  },
});
export const pigeonPage = definePage({
  id: "pigeon",
  title: "Pigeon",
  path: "pigeon",
  mode: workbenchModes.project,
  main: { kind: "view", view: inbox.ref, cardinality: "one" },
  slots: [],
});
const pigeonDetailPage = definePage({
  id: pageRef.id,
  title: "Message",
  path: "pigeon/message",
  mode: workbenchModes.project,
  parent: pigeonPage.ref,
  resource: { kinds: [message.ref] },
  main: { kind: "view", view: inbox.ref, cardinality: "one" },
  slots: [
    {
      id: "reader",
      region: "side",
      openOn: "page-resource",
      item: { kind: "binding", binding: { kinds: [message.ref], view: reader.ref, cardinality: "one" } },
    },
  ],
});
export default defineExtension({
  resourceKinds: [message],
  views: [inbox, reader],
  pages: [pigeonPage, pigeonDetailPage],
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
