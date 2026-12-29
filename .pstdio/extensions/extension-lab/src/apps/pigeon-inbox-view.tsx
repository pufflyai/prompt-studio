import { defineView, l10n } from "@pstdio/sdk/extensions";
import { List } from "@pstdio/sdk/extensions/components";
import { pigeonResource } from "../pigeon-refs";
import { examplesChanged } from "../state-events";
import { pigeonFolderMessages, pigeonMessages } from "./pigeon-messages";
import { openPigeonMessage, readPigeon } from "./pigeon-storage";

/** Rows take Reply, Star, Archive and Mark unread from the reader's message actions. */
export const pigeonInboxView = defineView({
  id: "pigeon-inbox",
  title: l10n("views.pigeon-inbox", "Inbox"),
  icon: "inbox",
  body: {
    kind: "composed",
    render: () => (
      <List
        refreshEvents={[examplesChanged]}
        emptyTitle={l10n("pigeon.empty", "No messages in this view")}
        attributes={[
          {
            id: "person",
            label: "Person",
            type: { kind: "string" },
            filterable: true,
            groupable: true,
            display: { kind: "text", position: "lead", width: 176 },
          },
          {
            id: "preview",
            label: "Preview",
            type: { kind: "string" },
            sortable: false,
            display: { kind: "text", position: "title" },
          },
          {
            id: "state",
            label: "State",
            type: {
              kind: "enum",
              options: [
                { value: "unread", label: "Unread", icon: "mail" },
                { value: "read", label: "Read", icon: "mail-open" },
              ],
            },
            filterable: true,
            groupable: true,
          },
          {
            id: "starred",
            label: "Starred",
            type: { kind: "enum", options: [{ value: "starred", label: "Starred", icon: "star", color: "yellow" }] },
            filterable: true,
          },
          { id: "time", label: "Time", type: { kind: "string" }, sortable: false, display: { kind: "text" } },
        ]}
        defaultSettings={{ columnGrouping: "none", displayProperties: ["person", "preview", "starred", "time"] }}
        query={async (ctx) => ({
          rows: pigeonFolderMessages(await readPigeon(ctx)).map((message) => ({
            id: message.id,
            title: message.subject,
            emphasized: message.unread,
            resource: pigeonResource(message, ctx),
            attributes: {
              person: message.sent ? `To ${message.email}` : message.sender,
              preview: message.preview,
              state: message.unread ? "unread" : "read",
              starred: message.starred ? "starred" : null,
              time: message.time,
            },
          })),
        })}
        onRowActivate={async (ctx, { row }) => {
          const state = await readPigeon(ctx);
          const message = pigeonMessages(state).find((item) => item.id === row.id);
          if (message) await openPigeonMessage(ctx, state, message);
        }}
      />
    ),
  },
});
