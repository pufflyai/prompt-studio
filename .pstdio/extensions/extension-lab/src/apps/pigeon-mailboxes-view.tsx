import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { composePigeonMessage, selectPigeonMailbox } from "./pigeon-commands";
import { pigeonFolderMessages, pigeonFolders, pigeonUnreadCount } from "./pigeon-messages";
import { readPigeon } from "./pigeon-storage";

export const pigeonMailboxesView = defineView({
  id: "pigeon-folders",
  title: l10n("views.pigeon-folders", "Mailboxes"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[examplesChanged]}
        header={async (ctx) => {
          const { draft } = await readPigeon(ctx);
          const started = Object.values(draft).some((value) => value.trim());
          return [
            {
              id: "actions",
              collapsible: false,
              nodes: [
                {
                  id: "compose",
                  label: l10n("pigeon.compose", "Compose"),
                  icon: "pen-line",
                  tags: started ? [{ id: "draft", label: "Draft" }] : [],
                  target: { kind: "command", target: { command: composePigeonMessage.ref } },
                },
              ],
            },
          ];
        }}
        body={async (ctx) => {
          const state = await readPigeon(ctx);
          return [
            {
              id: "mailboxes",
              label: l10n("views.pigeon-folders", "Mailboxes"),
              collapsible: false,
              nodes: pigeonFolders.map(({ label, icon }) => {
                const total = pigeonFolderMessages(state, label).length;
                const unread = pigeonUnreadCount(state, label);
                return {
                  id: label,
                  label,
                  icon,
                  selected: state.folder === label,
                  tooltip: `${total} ${total === 1 ? "message" : "messages"}, ${unread} unread`,
                  ...(unread && { badge: { label: String(unread) } }),
                  target: {
                    kind: "command" as const,
                    target: { command: selectPigeonMailbox.ref, params: { folder: label } },
                  },
                };
              }),
            },
          ];
        }}
      />
    ),
  },
});
