import {
  defineCommand,
  type ExtensionContextBase,
  type ExtensionSession,
  type ExtensionStorageApi,
  eventRef,
  l10n,
  params,
  type StorageRecordIndex,
} from "@pstdio/sdk/extensions";

export const sessionPinsChanged = eventRef<{ projectId: string }>({
  extensionId: "pstdio.pstdio-session-browser",
  id: "pins.changed",
});

export const sessionPinsIndex: StorageRecordIndex = {
  name: "pinned-sessions",
  fields: {
    sessionId: { path: ["pinnedSessionId"], type: "string" },
    pinned: { path: ["pinned"], type: "boolean" },
    order: { path: ["order"], type: "number" },
  },
  equality: ["pinned"],
  // Pins saved before ordering existed have no order and list after ordered pins.
  orderBy: [
    { field: "order", direction: "asc" },
    { field: "sessionId", direction: "asc" },
  ],
};
const recordValue = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const pinKey = (storage: ExtensionStorageApi, id: string) => storage.records.id(`pin:${id}`);
export const readSessionPins = async (ctx: ExtensionContextBase, sessions: Pick<ExtensionSession, "id">[]) => {
  const storage = ctx.storage.scope({ type: "project" });
  const records = await storage.records.readMany(sessions.map((session) => pinKey(storage, session.id)));
  const byId = new Map(records.map((record) => [record.recordId, record]));
  return new Map(
    sessions.map((session) => [session.id, recordValue(byId.get(pinKey(storage, session.id))?.value).pinned === true]),
  );
};
const readPinOrder = async (storage: ExtensionStorageApi) => {
  const pins: { sessionId: string; order: unknown }[] = [];
  let cursor: string | undefined;
  do {
    const page = await storage.records.query({
      index: sessionPinsIndex.name,
      where: { field: "pinned", op: "eq", value: true },
      limit: 50,
      ...(cursor ? { cursor } : {}),
    });
    const records = await storage.records.readMany(page.records.map((record) => record.recordId));
    for (const record of records) {
      const value = recordValue(record.value);
      if (typeof value.pinnedSessionId === "string")
        pins.push({ sessionId: value.pinnedSessionId, order: value.order });
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return pins;
};
/** Where a pinned session goes: next to another pinned session, or first when no neighbour is given. */
export type SessionPinPlacement = { before: string } | { after: string };
export const setSessionPinned = async (
  ctx: ExtensionContextBase,
  input: { sessionId: string; pinned: boolean; placement?: SessionPinPlacement },
) => {
  const storage = ctx.storage.scope({ type: "project" });
  const session = await ctx.sessions.get(input.sessionId);
  if (!session || session.archived) throw new Error("Session not found.");
  const edits: { recordId: string; replace: Record<string, string | number | boolean> }[] = [];
  if (!input.pinned)
    edits.push({ recordId: pinKey(storage, session.id), replace: { pinnedSessionId: session.id, pinned: false } });
  else {
    const pins = (await readPinOrder(storage)).filter((pin) => pin.sessionId !== session.id);
    const { placement } = input;
    let at = 0;
    if (placement) {
      const neighbour = "before" in placement ? placement.before : placement.after;
      const found = pins.findIndex((pin) => pin.sessionId === neighbour);
      if (found >= 0) at = "before" in placement ? found : found + 1;
    }
    pins.splice(at, 0, { sessionId: session.id, order: undefined });
    // Renumber only the pins whose position changed; this also gives older unordered pins a place.
    pins.forEach((pin, order) => {
      if (pin.order !== order)
        edits.push({
          recordId: pinKey(storage, pin.sessionId),
          replace: { pinnedSessionId: pin.sessionId, pinned: true, order },
        });
    });
  }
  for (let start = 0; start < edits.length; start += 100)
    await storage.records.commit({ operationId: storage.ids.create(), edits: edits.slice(start, start + 100) });
  await ctx.events.emit(sessionPinsChanged, { projectId: ctx.projectId });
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
  const storage = ctx.storage.scope({ type: "project" });
  const page = await storage.records.query({
    index: sessionPinsIndex.name,
    where: { field: "pinned", op: "eq", value: true },
    limit: 50,
    ...(cursor ? { cursor } : {}),
  });
  const records = await storage.records.readMany(page.records.map((record) => record.recordId));
  const sessions = await Promise.all(
    records.map((record) =>
      typeof recordValue(record.value).pinnedSessionId === "string"
        ? ctx.sessions.get(String(recordValue(record.value).pinnedSessionId))
        : undefined,
    ),
  );
  return {
    items: sessions
      .filter((session) => session != null)
      .filter(
        (session) =>
          !session.archived &&
          (!workspaceId || session.workspaceId === workspaceId) &&
          (!filter || session.title.toLocaleLowerCase().includes(filter.toLocaleLowerCase())),
      ),
    nextCursor: page.cursor ?? undefined,
  };
};
