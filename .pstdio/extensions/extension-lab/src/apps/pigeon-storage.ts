import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { readExampleState, writeExampleState } from "../example-state";
import { openPigeonReader } from "../pigeon-refs";
import { examplesChanged } from "../state-events";
import type { PigeonMessage, PigeonState } from "./pigeon-messages";

type MailContext = Pick<ExtensionContextBase, "storage" | "events">;

export const readPigeon = (ctx: Pick<ExtensionContextBase, "storage">): Promise<PigeonState> =>
  readExampleState(ctx.storage, "pigeon");

export const savePigeon = async (ctx: MailContext, changes: Partial<PigeonState>) => {
  await writeExampleState(
    ctx.storage,
    "pigeon",
    Object.entries(changes).map(([key, value]) => ({ path: [key], value })),
  );
  await ctx.events.emit(examplesChanged, { name: "pigeon" });
};

/** Shows a message in the reader and marks it read, in the same save as the change that led to it. */
export const openPigeonMessage = async (
  ctx: MailContext & Pick<ExtensionContextBase, "navigation" | "extensionId" | "projectId">,
  state: PigeonState,
  message: PigeonMessage,
  changes: Partial<PigeonState> = {},
) => {
  await savePigeon(ctx, {
    readIds: [...new Set([...state.readIds, message.id])],
    unreadIds: state.unreadIds.filter((id) => id !== message.id),
    openedId: message.id,
    notice: "",
    ...changes,
  });
  ctx.navigation.open(openPigeonReader({ ...message, unread: false }, ctx));
};
