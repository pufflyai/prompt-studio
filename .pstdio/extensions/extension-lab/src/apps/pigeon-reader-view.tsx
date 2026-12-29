import { defineView, l10n, type ResourceKindExtension } from "@pstdio/sdk/extensions";
import { Action, File } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { replyToPigeonMessage, togglePigeonArchive, togglePigeonStar, togglePigeonUnread } from "./pigeon-commands";
import { pigeonMessages } from "./pigeon-messages";
import { readPigeon } from "./pigeon-storage";

/** Shown as buttons on the open message. The kind of resource lists the same ones for its rows. */
export const messageActions: NonNullable<ResourceKindExtension["actions"]> = [
  { command: replyToPigeonMessage.ref, icon: "reply" },
  {
    command: togglePigeonStar.ref,
    icon: "star",
    label: l10n("pigeon.star", "Star"),
    when: { metadata: { starred: false } },
  },
  {
    command: togglePigeonStar.ref,
    icon: "star-off",
    label: l10n("pigeon.unstar", "Unstar"),
    when: { metadata: { starred: true } },
  },
  {
    command: togglePigeonArchive.ref,
    icon: "archive",
    label: l10n("pigeon.archive", "Archive"),
    when: { metadata: { archived: false, sent: false } },
  },
  {
    command: togglePigeonArchive.ref,
    icon: "archive-restore",
    label: l10n("pigeon.restore", "Restore to inbox"),
    when: { metadata: { archived: true, sent: false } },
  },
  {
    command: togglePigeonUnread.ref,
    icon: "mail",
    label: l10n("pigeon.markUnread", "Mark unread"),
    when: { metadata: { unread: false, sent: false } },
  },
  {
    command: togglePigeonUnread.ref,
    icon: "mail-open",
    label: l10n("pigeon.markRead", "Mark read"),
    when: { metadata: { unread: true, sent: false } },
  },
];

export const pigeonReaderView = defineView({
  id: "pigeon-reader",
  title: l10n("views.pigeon-reader", "Message"),
  icon: "mail-open",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          refreshEvents={[examplesChanged]}
          load={async (ctx, { renderer }) => {
            const message = pigeonMessages(await readPigeon(ctx)).find((item) => item.id === renderer.resource?.id);
            if (!message) return { emptyState: { title: "Select a message to read it" } };
            const to = message.sent ? message.email : "Ari Park";
            return {
              fileName: "message.md",
              editable: false,
              content: [
                `# ${message.subject}`,
                `**${message.sender}** to ${to} · ${message.time}`,
                "---",
                ...message.body,
              ].join("\n\n"),
            };
          }}
        />
        {messageActions.map(({ command, label, icon, when }) => (
          <Action key={icon} subject="view" command={command} label={label} icon={icon} when={when} />
        ))}
      </>
    ),
  },
});
