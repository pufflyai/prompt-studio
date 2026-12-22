import { projectRecordId } from "@pstdio/sdk/data";
import {
  defineCommand,
  type ExtensionContextBase,
  type ExtensionSession,
  type ExtensionStorageApi,
  eventRef,
  l10n,
  params,
  type RecordEdit,
} from "@pstdio/sdk/extensions";

export const sessionPinsChanged = eventRef<{ projectId: string }>({
  extensionId: "pstdio.session-browser",
  id: "pins.changed",
});

const pinKey = (ctx: ExtensionContextBase, id: string) => projectRecordId(ctx.projectId, `pin:${id}`);
export const readSessionPins = async (ctx: ExtensionContextBase, sessions: Pick<ExtensionSession, "id">[]) => {
  const pinned = new Map<string, boolean>();
  for (let start = 0; start < sessions.length; start += 100) {
    const batch = sessions.slice(start, start + 100);
    const rows = await ctx.storage.records.getMany(batch.map(({ id }) => pinKey(ctx, id)));
    batch.forEach(({ id }, index) => {
      pinned.set(id, rows[index]?.value.pinned === true);
    });
  }
  return pinned;
};

interface Pin {
  sessionId: string;
  order?: number;
}

const appendPins = (pins: Pin[], rows: { value: Record<string, unknown> }[], mode: string) => {
  for (const { value } of rows) {
    if (typeof value.pinnedSessionId !== "string") continue;
    const order = typeof value.order === "number" ? value.order : undefined;
    if (mode !== "legacy" && order === undefined) mode = "mixed";
    else pins.push({ sessionId: value.pinnedSessionId, order });
  }
  return mode;
};

// SQLite sorts missing orders first. Defer that prefix until the numbered pins have been shown.
const readPinPage = async (storage: ExtensionStorageApi, cursor?: string) => {
  const pins: Pin[] = [];
  let observed: string | undefined;
  let mode = cursor?.split(":", 1)[0] ?? "ordered";
  let after = cursor?.slice(cursor.indexOf(":") + 1) || undefined;
  let nextCursor: string | undefined;
  while (pins.length < 50) {
    const legacy = mode === "legacy";
    const page = await storage.records.query({
      kind: "pin",
      where: legacy ? { "/pinned": true, "/order": null } : { "/pinned": true },
      orderBy: legacy ? "id" : "/order",
      limit: 50 - pins.length,
      after,
    });
    observed ??= page.at;
    mode = appendPins(pins, page.rows, mode);
    after = page.next ?? undefined;
    if (!after && mode === "mixed") mode = "legacy";
    else if (!after) break;
    if (pins.length === 50) nextCursor = `${mode}:${after ?? ""}`;
  }
  return { pins, observed, nextCursor };
};

const pinOrder = async (ctx: ExtensionContextBase, sessionId: string, placement?: SessionPinPlacement) => {
  const first = await readPinPage(ctx.storage);
  const current = first.pins;
  let cursor = first.nextCursor;
  while (cursor) {
    const page = await readPinPage(ctx.storage, cursor);
    current.push(...page.pins);
    cursor = page.nextCursor;
  }
  const source = current.find((pin) => pin.sessionId === sessionId);
  const pins = current.filter((pin) => pin.sessionId !== sessionId);
  let at = 0;
  if (placement) {
    const neighbour = "before" in placement ? placement.before : placement.after;
    const found = pins.findIndex((pin) => pin.sessionId === neighbour);
    if (found < 0) return;
    at = "before" in placement ? found : found + 1;
  }
  pins.splice(at, 0, source ?? { sessionId });
  const edits: RecordEdit[] = [];
  pins.forEach((pin, order) => {
    if (pin.order === order) return;
    const id = pinKey(ctx, pin.sessionId);
    if (!source && pin.sessionId === sessionId)
      edits.push({ id, kind: "pin", replace: { pinnedSessionId: sessionId, pinned: true, order } });
    else edits.push({ id, kind: "pin", set: { "/order": order } });
  });
  return { edits, conditional: true, observed: first.observed };
};

/** Where a pinned session goes: next to another pinned session, or first when no neighbour is given. */
export type SessionPinPlacement = { before: string } | { after: string };
export const setSessionPinned = async (
  ctx: ExtensionContextBase,
  input: { sessionId: string; pinned: boolean; placement?: SessionPinPlacement },
) => {
  const session = await ctx.sessions.get(input.sessionId);
  if (!session || session.archived) throw new Error("Session not found.");
  const { records } = ctx.storage;
  // Retry one local race against the new order. Never recreate an unpinned neighbour.
  for (let attempt = 0; attempt < 2; attempt++) {
    const change = input.pinned
      ? await pinOrder(ctx, session.id, input.placement)
      : {
          edits: [
            { id: pinKey(ctx, session.id), kind: "pin", replace: { pinnedSessionId: session.id, pinned: false } },
          ],
        };
    if (!change?.edits.length) return;
    const result = await records.commit({ operationId: records.ids.create(), ...change });
    if (result.state === "refused") continue;
    await ctx.events.emit(sessionPinsChanged, { projectId: ctx.projectId });
    return;
  }
  throw new Error("The pinned sessions changed. Check the list and try again.");
};

export const pinSession = defineCommand({
  id: "pin",
  title: l10n("commands.pin", "Pin session"),
  cli: true,
  params: {
    sessionId: params.text({ required: true, resolvedFrom: "resource" }),
    pinned: params.boolean({ required: true }),
  },
  run: setSessionPinned,
});
export const readPinnedSessions = async (
  ctx: ExtensionContextBase,
  workspaceId?: string,
  filter?: string,
  cursor?: string,
) => {
  const { pins, nextCursor } = await readPinPage(ctx.storage, cursor);
  const sessions = await Promise.all(pins.map((pin) => ctx.sessions.get(pin.sessionId)));
  return {
    items: sessions
      .filter((session) => session != null)
      .filter(
        (session) =>
          !session.archived &&
          (!workspaceId || session.workspaceId === workspaceId) &&
          (!filter || session.title.toLocaleLowerCase().includes(filter.toLocaleLowerCase())),
      ),
    nextCursor,
  };
};
