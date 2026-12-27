import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { openPigeonComposer, pigeonHomePage, pigeonResource } from "../pigeon-refs";
import { pigeonFolderMessages, pigeonFolders, pigeonMessages } from "./pigeon-messages";
import { openPigeonMessage, readPigeon, savePigeon } from "./pigeon-storage";

// The host fills this from the open message or the chosen row: the resource type followed by "Id".
const target = { pigeonThreadId: params.text({ required: true, resolvedFrom: "resource" }) };

const readMessage = async (ctx: Pick<CommandContext, "storage">, id: string) => {
  const state = await readPigeon(ctx);
  const message = pigeonMessages(state).find((item) => item.id === id);
  if (!message) throw new Error("This message no longer exists.");
  return { state, message };
};
const toggled = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]);

export const selectPigeonMailbox = defineCommand({
  id: "pigeon.mailboxes.select",
  title: l10n("commands.pigeonSelectMailbox", "Open mailbox"),
  cli: { path: ["pigeon", "mailboxes", "select"] },
  params: {
    folder: params.select({ required: true, options: pigeonFolders.map(({ label }) => ({ value: label, label })) }),
  },
  async run(ctx, { folder }) {
    if (!pigeonFolders.some(({ label }) => label === folder)) throw new Error(`Unknown mailbox: ${folder}`);
    await savePigeon(ctx, { folder, notice: "" });
    return { folder };
  },
});

export const composePigeonMessage = defineCommand({
  id: "pigeon.messages.compose",
  title: l10n("commands.pigeonCompose", "Compose"),
  params: {},
  async run(ctx) {
    ctx.navigation.open({
      kind: "compound",
      targets: [{ kind: "page", page: pigeonHomePage }, openPigeonComposer(ctx.storage.records.ids.create(), ctx)],
    });
  },
});

export const replyToPigeonMessage = defineCommand({
  id: "pigeon.messages.reply",
  title: l10n("commands.pigeonReply", "Reply"),
  params: target,
  async run(ctx, { pigeonThreadId: id }) {
    const { message } = await readMessage(ctx, id);
    const subject = message.subject.startsWith("Re:") ? message.subject : `Re: ${message.subject}`;
    await savePigeon(ctx, { draft: { to: message.email, subject, body: "" }, notice: "" });
    ctx.navigation.open(openPigeonComposer(ctx.storage.records.ids.create(), ctx));
  },
});

export const togglePigeonStar = defineCommand({
  id: "pigeon.messages.star",
  title: l10n("commands.pigeonStar", "Star or unstar message"),
  cli: { path: ["pigeon", "messages", "star"] },
  params: target,
  async run(ctx, { pigeonThreadId: id }) {
    const { state, message } = await readMessage(ctx, id);
    await savePigeon(ctx, { starredIds: toggled(state.starredIds, id), notice: "" });
    return { id, starred: !message.starred };
  },
});

export const togglePigeonArchive = defineCommand({
  id: "pigeon.messages.archive",
  title: l10n("commands.pigeonArchive", "Archive or restore message"),
  cli: { path: ["pigeon", "messages", "archive"] },
  params: target,
  async run(ctx, { pigeonThreadId: id }) {
    const { state, message } = await readMessage(ctx, id);
    if (message.sent) throw new Error("Sent messages stay in Sent.");
    const archivedIds = toggled(state.archivedIds, id);
    // Only the reader moves on: archiving another row leaves the open message alone.
    const next = state.openedId === id ? pigeonFolderMessages(state).find((item) => item.id !== id) : undefined;
    if (next) await openPigeonMessage(ctx, state, next, { archivedIds });
    else await savePigeon(ctx, { archivedIds, notice: "" });
    return { id, archived: !message.archived };
  },
});

export const togglePigeonUnread = defineCommand({
  id: "pigeon.messages.unread",
  title: l10n("commands.pigeonUnread", "Mark message read or unread"),
  cli: { path: ["pigeon", "messages", "unread"] },
  params: target,
  async run(ctx, { pigeonThreadId: id }) {
    const { state, message } = await readMessage(ctx, id);
    if (message.sent) throw new Error("Sent messages are always read.");
    const unreadIds = state.unreadIds.filter((value) => value !== id);
    await savePigeon(ctx, {
      readIds: [...new Set([...state.readIds, id])],
      unreadIds: message.unread ? unreadIds : [...unreadIds, id],
      notice: "",
    });
    return { id, unread: !message.unread };
  },
});

/** Keeps the title and Actions of an open message current. */
export const resolvePigeonMessage = defineCommand({
  id: "pigeon.messages.resolve",
  title: l10n("commands.pigeonResolve", "Resolve message"),
  async run(ctx) {
    const message = pigeonMessages(await readPigeon(ctx)).find((item) => item.id === ctx.resource?.id);
    return message ? pigeonResource(message, ctx) : null;
  },
});

export const pigeonCommands = {
  "pigeon.mailboxes.select": selectPigeonMailbox,
  "pigeon.messages.compose": composePigeonMessage,
  "pigeon.messages.reply": replyToPigeonMessage,
  "pigeon.messages.star": togglePigeonStar,
  "pigeon.messages.archive": togglePigeonArchive,
  "pigeon.messages.unread": togglePigeonUnread,
  "pigeon.messages.resolve": resolvePigeonMessage,
};
