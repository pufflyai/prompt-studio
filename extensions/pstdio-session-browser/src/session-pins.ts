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

const comparePins = (left: Pin, right: Pin) => {
  const a = left.order ?? Infinity;
  const b = right.order ?? Infinity;
  if (a !== b) return a - b;
  if (left.sessionId === right.sessionId) return 0;
  return left.sessionId < right.sessionId ? -1 : 1;
};

interface PinQuery {
  workspaceId?: string;
  filter?: string;
  cursor?: string;
  history?: ReturnType<ExtensionContextBase["sessions"]["query"]>;
}

export const readPinnedSessions = async (ctx: ExtensionContextBase, input: PinQuery = {}) => {
  const storage = ctx.storage;
  const [page, history] = await Promise.all([readPinPage(storage, input.cursor), input.history]);
  const sessions = new Map(history?.items.map((session) => [session.id, session]));
  const indexed = new Set(page.pins.map((pin) => pinKey(ctx, pin.sessionId)));
  // One snapshot for both sections. Each page contributes at most 50 of the 100 allowed keys.
  const keys = new Set(indexed);
  for (const id of sessions.keys()) keys.add(pinKey(ctx, id));
  const records = keys.size ? await storage.records.getMany([...keys]) : [];
  const saved = records.flatMap((row) => {
    if (row?.kind !== "pin" || row.value.pinned !== true || typeof row.value.pinnedSessionId !== "string") return [];
    return [
      {
        recordId: row.id,
        sessionId: row.value.pinnedSessionId,
        order: typeof row.value.order === "number" ? row.value.order : undefined,
      },
    ];
  });
  const pinned = new Set(saved.map((pin) => pin.sessionId));
  // A concurrent pin can already be in the history batch. With multiple pages it belongs on its own page.
  const complete = !input.cursor && !page.nextCursor;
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
    nextCursor: page.nextCursor ?? undefined,
    history: history?.items.filter((session) => !pinned.has(session.id)) ?? [],
    historyCursor: history?.nextCursor ?? undefined,
  };
};
