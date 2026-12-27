import {
  defineCommand,
  type ExtensionContextBase,
  type ExtensionSession,
  type ExtensionStorageApi,
  eventRef,
  l10n,
  params,
  type StorageGroup,
  type StorageRecord,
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
interface Pin {
  sessionId: string;
  order?: number;
  revision?: string;
}

// The index can be older than the values and revisions returned by readMany.
const comparePins = (left: Pin, right: Pin) => {
  const a = left.order ?? Infinity;
  const b = right.order ?? Infinity;
  if (a !== b) return a - b;
  if (left.sessionId === right.sessionId) return 0;
  return left.sessionId < right.sessionId ? -1 : 1;
};

const queryPins = (storage: ExtensionStorageApi, cursor?: string) =>
  storage.records.query({
    index: sessionPinsIndex.name,
    where: { field: "pinned", op: "eq", value: true },
    limit: 50,
    ...(cursor ? { cursor } : {}),
  });

const savedPins = (records: StorageRecord[]) => {
  const pins: (Pin & { recordId: string })[] = [];
  for (const record of records) {
    const value = recordValue(record.value);
    if (value.pinned !== true || typeof value.pinnedSessionId !== "string") continue;
    pins.push({
      recordId: record.recordId,
      sessionId: value.pinnedSessionId,
      order: typeof value.order === "number" ? value.order : undefined,
      revision: record.revision,
    });
  }
  return pins;
};

const readPinOrder = async (storage: ExtensionStorageApi) => {
  const pins: Pin[] = [];
  let cursor: string | undefined;
  do {
    const page = await queryPins(storage, cursor);
    const records = await storage.records.readMany(page.records.map((record) => record.recordId));
    pins.push(...savedPins(records));
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return pins.sort(comparePins);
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
  const edits: StorageGroup["edits"] = [];
  if (!input.pinned)
    edits.push({ recordId: pinKey(storage, session.id), replace: { pinnedSessionId: session.id, pinned: false } });
  else {
    const current = await readPinOrder(storage);
    const source = current.find((pin) => pin.sessionId === session.id);
    const pins = current.filter((pin) => pin.sessionId !== session.id);
    const { placement } = input;
    let at = 0;
    if (placement) {
      const neighbour = "before" in placement ? placement.before : placement.after;
      const found = pins.findIndex((pin) => pin.sessionId === neighbour);
      if (found < 0) return;
      at = "before" in placement ? found : found + 1;
    }
    pins.splice(at, 0, source ?? { sessionId: session.id });
    // Renumber only the pins whose position changed; this also gives older unordered pins a place.
    pins.forEach((pin, order) => {
      if (pin.order === order) return;
      const recordId = pinKey(storage, pin.sessionId);
      // An order change must never restore a pin removed by another client.
      if (pin.revision) edits.push({ recordId, expectedRevision: pin.revision, set: { "/order": order } });
      else edits.push({ recordId, replace: { pinnedSessionId: pin.sessionId, pinned: true, order } });
    });
  }
  await savePinEdits(ctx, storage, edits);
};

const savePinEdits = async (ctx: ExtensionContextBase, storage: ExtensionStorageApi, edits: StorageGroup["edits"]) => {
  for (let start = 0; start < edits.length; start += 100) {
    try {
      const result = await storage.records.commit({
        operationId: storage.ids.create(),
        edits: edits.slice(start, start + 100),
      });
      if (result.state === "refused") throw new Error(result.reason ?? "Could not save pinned sessions.");
    } catch (error) {
      if (start === 0) throw error;
      await ctx.events.emit(sessionPinsChanged, { projectId: ctx.projectId });
      throw new Error("Only part of the pinned session order was saved. Check the list and try again.", {
        cause: error,
      });
    }
  }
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

interface PinQuery {
  workspaceId?: string;
  filter?: string;
  cursor?: string;
  history?: ReturnType<ExtensionContextBase["sessions"]["query"]>;
}

export const readPinnedSessions = async (ctx: ExtensionContextBase, input: PinQuery = {}) => {
  const storage = ctx.storage.scope({ type: "project" });
  const [page, history] = await Promise.all([queryPins(storage, input.cursor), input.history]);
  const sessions = new Map(history?.items.map((session) => [session.id, session]));
  const indexed = new Set(page.records.map((record) => record.recordId));
  // One snapshot for both sections. Each page contributes at most 50 of the 100 allowed keys.
  const keys = new Set(indexed);
  for (const id of sessions.keys()) keys.add(pinKey(storage, id));
  const records = keys.size ? await storage.records.readMany([...keys]) : [];
  const saved = savedPins(records);
  const pinned = new Set(saved.map((pin) => pin.sessionId));
  // A concurrent pin can already be in the history batch. With multiple pages it belongs on its own page.
  const complete = !input.cursor && !page.cursor;
  const pins = saved.filter((pin) => complete || indexed.has(pin.recordId)).sort(comparePins);
  const ids = pins.map((pin) => pin.sessionId).filter((id) => !sessions.has(id));
  if (ids.length) {
    const missing = await ctx.sessions.query({ ids, limit: ids.length });
    for (const session of missing.items) sessions.set(session.id, session);
  }
  const { workspaceId, filter } = input;
  return {
    items: pins
      .map((pin) => sessions.get(pin.sessionId))
      .filter((session) => session != null)
      .filter(
        (session) =>
          !session.archived &&
          (!workspaceId || session.workspaceId === workspaceId) &&
          (!filter || session.title.toLocaleLowerCase().includes(filter.toLocaleLowerCase())),
      ),
    nextCursor: page.cursor ?? undefined,
    history: history?.items.filter((session) => !pinned.has(session.id)) ?? [],
    historyCursor: history?.nextCursor ?? undefined,
  };
};
