import { stat } from "node:fs/promises";
import { sessionMessageSchema } from "pstdio-api-contracts";
import type {
  SessionHistoryApi,
  SessionHistoryHit,
  SessionHistoryPage,
  SessionHistoryQuery,
} from "pstdio-api-contracts/extension-kernel";
import { z } from "zod";
import { readCheckpointPage } from "../../sessions/checkpoint-page";
import {
  decodeHistoryCursor,
  encodeHistoryCursor,
  type HistoryCursor,
  historyFingerprint,
  historyQuery,
} from "../../sessions/history-query";
import type { ExtensionsRouteDeps } from "../deps";
import { createSessionAccess, type SessionApiScope } from "./session-access";

const scanBudget = 256 * 1024;
const messageBudget = 64 * 1024;
const excerptBudget = 4096;
const textBytes = new TextEncoder();
function excerpt(text: string, maximum: number) {
  const bytes = textBytes.encode(text);
  return {
    text: new TextDecoder().decode(bytes.subarray(0, maximum), { stream: true }),
    truncated: bytes.length > maximum,
  };
}
const fileFingerprint = async (file: { id: string; storage_path: string; hash: unknown; updated_at: string }) => {
  try {
    const info = await stat(file.storage_path);
    return historyFingerprint([file.id, file.hash, file.updated_at, info.size, info.mtimeMs]);
  } catch {
    return null;
  }
};
function precedingStart(text: string, position: number, budget: number) {
  let start = position;
  let used = 0;
  while (start > 0) {
    const last = text.charCodeAt(start - 1);
    const previous = text.charCodeAt(start - 2);
    const pair = last >= 0xdc00 && last <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff;
    const width = pair ? 2 : 1;
    const bytes = textBytes.encode(text.slice(start - width, start)).byteLength;
    if (used + bytes > budget) break;
    used += bytes;
    start -= width;
  }
  return start;
}
function matchStart(text: string, maximumBytes: number, query?: string) {
  if (!query) return 0;
  const foldedQuery = query.toLowerCase();
  const foldedPosition = text.toLowerCase().indexOf(foldedQuery);
  if (foldedPosition < 0) return null;
  let original = 0;
  let folded = 0;
  for (const character of text) {
    if (folded + character.toLowerCase().length > foldedPosition) break;
    folded += character.toLowerCase().length;
    original += character.length;
  }
  let matchedEnd = original;
  let foldedEnd = folded;
  for (const character of text.slice(original)) {
    matchedEnd += character.length;
    foldedEnd += character.toLowerCase().length;
    if (foldedEnd >= foldedPosition + foldedQuery.length) break;
  }
  const matchBytes = textBytes.encode(text.slice(original, matchedEnd)).byteLength;
  const contextBytes = Math.min(120, Math.max(0, maximumBytes - matchBytes));
  return precedingStart(text, original, contextBytes);
}
function matchingHit(
  value: unknown,
  sessionId: string,
  query: ReturnType<typeof historyQuery.parse>,
  remaining: number,
) {
  const parsed = sessionMessageSchema.safeParse(value);
  if (!parsed.success) throw new Error("checkpoint_unavailable");
  const message = parsed.data;
  if (message.role !== "user" && message.role !== "assistant") return null;
  if (query.createdFrom && (message.createdAt === undefined || message.createdAt < Date.parse(query.createdFrom)))
    return null;
  if (query.createdTo && (message.createdAt === undefined || message.createdAt > Date.parse(query.createdTo)))
    return null;
  const text = message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
  const maximumBytes = Math.min(remaining, excerptBudget);
  const start = matchStart(text, maximumBytes, query.query);
  if (!text || start === null) return null;
  const rendered = excerpt(text.slice(start), maximumBytes);
  const hit: SessionHistoryHit = {
    sessionId,
    messageId: message.id,
    role: message.role,
    excerpt: rendered.text,
    truncated: rendered.truncated || start > 0,
    ...(message.createdAt !== undefined ? { createdAt: message.createdAt } : {}),
    ...(message.sender?.requestId ? { requestId: message.sender.requestId } : {}),
  };
  return hit;
}

function parseQuery(raw: SessionHistoryQuery) {
  const query = historyQuery.parse(raw);
  if (query.createdFrom && query.createdTo && Date.parse(query.createdFrom) > Date.parse(query.createdTo))
    throw new Error("Choose an ordered date range.");
  return query;
}
const unavailablePage = (sessionId: string, nextCursor: string | null): SessionHistoryPage => ({
  items: [],
  nextCursor,
  coverage: "unavailable",
  unavailable: [{ sessionId, code: "checkpoint_unavailable" }],
  scannedBytes: 0,
});
function matchesOutcome(outcome: string | undefined, status: string, cursor: HistoryCursor) {
  if (!outcome || status === outcome) return true;
  if (cursor.fingerprint) throw new Error("stale_history_cursor");
  return false;
}
const emptyPage = (): SessionHistoryPage => ({
  items: [],
  nextCursor: null,
  coverage: "complete",
  unavailable: [],
  scannedBytes: 0,
});
function appendMessages(
  values: unknown[],
  id: string,
  query: ReturnType<typeof historyQuery.parse>,
  state: { foundMessage: boolean; usedBytes: number },
  result: SessionHistoryPage,
  messageId?: string,
) {
  for (const value of values) {
    const message = sessionMessageSchema.parse(value);
    if (!state.foundMessage && message.id === messageId) state.foundMessage = true;
    if (!state.foundMessage) continue;
    const hit = matchingHit(message, id, query, query.maxBytes - state.usedBytes);
    if (!hit) continue;
    // A one-message read can be retried from its prior checkpoint on a fresh page.
    if (hit.truncated && state.usedBytes && query.maxBytes - state.usedBytes < excerptBudget) return false;
    if (!hit.excerpt) {
      result.coverage = "partial";
      if (!result.unavailable.length) result.unavailable.push({ sessionId: id, code: "oversized_message" });
      continue;
    }
    state.usedBytes += textBytes.encode(hit.excerpt).byteLength;
    result.items.push(hit);
  }
  return true;
}
async function scanCheckpoint(
  path: string,
  id: string,
  query: ReturnType<typeof historyQuery.parse>,
  cursor: HistoryCursor,
  signal?: AbortSignal,
  messageId?: string,
) {
  const result = emptyPage();
  const state = { foundMessage: cursor.foundMessage ?? !messageId, usedBytes: 0 };
  let position = cursor.checkpoint;
  let done = false;
  while (
    result.scannedBytes <= scanBudget - messageBudget &&
    result.items.length < query.limit &&
    state.usedBytes < query.maxBytes
  ) {
    signal?.throwIfAborted();
    const page = await readCheckpointPage(path, {
      cursor: position,
      limit: 1,
      maxScanBytes: scanBudget - result.scannedBytes,
      maxValueBytes: messageBudget,
      signal,
    });
    result.scannedBytes += page.scannedBytes;
    if (!appendMessages(page.values, id, query, state, result, messageId)) break;
    position = page.cursor ?? undefined;
    if (page.omittedValues || position?.skipping) {
      result.coverage = "partial";
      if (!result.unavailable.length) result.unavailable.push({ sessionId: id, code: "oversized_message" });
    }
    if (!page.cursor) {
      done = true;
      break;
    }
  }
  signal?.throwIfAborted();
  return { result, position, done, foundMessage: state.foundMessage };
}

async function tryScanCheckpoint(...input: Parameters<typeof scanCheckpoint>) {
  try {
    return await scanCheckpoint(...input);
  } catch {
    input[4]?.throwIfAborted();
    return null;
  }
}
async function verifySnapshot(
  current: unknown,
  expected: string,
  file: Parameters<typeof fileFingerprint>[0],
  fingerprint: string,
) {
  const source = z.object({ session_file_id: z.string() }).safeParse(current);
  if (!source.success || source.data.session_file_id !== expected || (await fileFingerprint(file)) !== fingerprint)
    throw new Error("stale_history_cursor");
}

export const createSessionHistoryApi = (deps: ExtensionsRouteDeps, scope: SessionApiScope): SessionHistoryApi => {
  const { read, requireReadableSession, getProjectSession } = createSessionAccess(deps, scope);
  const selectSession = async (query: ReturnType<typeof historyQuery.parse>, cursor: HistoryCursor) => {
    const id = query.selection.sessionIds[cursor.selectionIndex];
    if (!id) throw new Error("stale_history_cursor");
    await read(() => requireReadableSession(id));
    return {
      id,
      next:
        cursor.selectionIndex + 1 < query.selection.sessionIds.length
          ? { ...cursor, selectionIndex: cursor.selectionIndex + 1 }
          : null,
    };
  };
  const execute = async (raw: SessionHistoryQuery, messageId?: string) => {
    const query = parseQuery(raw);
    const queryHash = historyFingerprint([
      scope.projectId,
      scope.extensionId,
      query.selection,
      query.query,
      query.createdFrom,
      query.createdTo,
      query.outcome,
      messageId,
    ]);
    const cursor = decodeHistoryCursor(query.cursor, queryHash);
    const selected = await selectSession(query, cursor);
    const result: SessionHistoryPage = {
      items: [],
      nextCursor: null,
      coverage: "complete",
      unavailable: [],
      scannedBytes: 0,
    };
    const nextSession = () => {
      if (!selected.next) return null;
      const { checkpoint: _checkpoint, fingerprint: _fingerprint, foundMessage: _found, ...next } = selected.next;
      return encodeHistoryCursor(next);
    };
    const id = selected.id;
    const session = await read(() => requireReadableSession(id));
    if (!matchesOutcome(query.outcome, session.status, cursor)) {
      result.nextCursor = nextSession();
      return result;
    }
    const local = await read(() => getProjectSession(id));
    if (!local?.session_file_id) {
      result.coverage = "unavailable";
      result.unavailable.push({ sessionId: id, code: local ? "checkpoint_unavailable" : "native_history_unavailable" });
      result.nextCursor = nextSession();
      return result;
    }
    const file = await read(() => deps.fileService.get(local.session_file_id!));
    if (!file || file.project_id !== scope.projectId) throw new Error("checkpoint_unavailable");
    const fingerprint = await read(() => fileFingerprint(file));
    if (!fingerprint) return unavailablePage(id, nextSession());
    if (cursor.fingerprint && cursor.fingerprint !== fingerprint) throw new Error("stale_history_cursor");
    const scanned = await tryScanCheckpoint(file.storage_path, id, query, cursor, scope.signal, messageId);
    if (!scanned) return unavailablePage(id, nextSession());
    Object.assign(result, scanned.result);
    // Recheck both authorization and the snapshot before returning any source text.
    const current = await read(() => requireReadableSession(id));
    await read(() => verifySnapshot(current, local.session_file_id!, file, fingerprint));
    result.nextCursor = scanned.done
      ? nextSession()
      : encodeHistoryCursor({
          ...cursor,
          checkpoint: scanned.position,
          fingerprint,
          foundMessage: scanned.foundMessage,
        });
    return result;
  };
  return {
    search: (input) => execute(input),
    read: (input) => {
      const request = z
        .strictObject({
          sessionId: z.string().min(1),
          messageId: z.string().optional(),
          cursor: z.string().optional(),
          limit: z.number().optional(),
          maxBytes: z.number().optional(),
        })
        .parse(input);
      return execute(
        {
          selection: { sessionIds: [request.sessionId] },
          cursor: request.cursor,
          limit: request.limit,
          maxBytes: request.maxBytes,
        },
        request.messageId,
      );
    },
  };
};
