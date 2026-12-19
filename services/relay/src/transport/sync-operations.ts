import {
  blobBeginSchema,
  blobManifestBeginSchema,
  blobReadSchema,
  fingerprintSchema,
  readRequestSchema,
  recordsSyncProtocolVersion,
  type SyncRoute,
  stateEnvelopeSchema,
  supportedSyncProtocolVersions,
  syncBlobReferencesFeature,
  syncDocumentFormatHeader,
  syncProtocolHeader,
  syncProtocolVersion,
  updateEnvelopeSchema,
} from "pstdio-sync-contracts";
import type { z } from "zod";
import { projectKey, rejection, type SyncCaller } from "../storage/accounts";
import type { RelayOwners } from "./owners";
import { relayResponse } from "./responses";
import { putSingleBlob } from "./single-blob";

// Base64 adds a third; the rest covers JSON field names and IDs.
const jsonBound = (bytes: number) => Math.ceil((bytes * 4) / 3) + 64 * 1024;

/** Reads a JSON body without buffering more than `limit` bytes. */
const readJson = async <T extends z.ZodType>(request: Request, schema: T, limit: number, signal: AbortSignal) => {
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw rejection(413, "too-large");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  if (reader) {
    const cancel = () => void reader.cancel(signal.reason).catch(() => {});
    signal.addEventListener("abort", cancel, { once: true });
    try {
      for (;;) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw rejection(413, "too-large");
        chunks.push(value);
      }
    } catch (error) {
      cancel();
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel);
      reader.releaseLock();
    }
  }
  signal.throwIfAborted();
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw rejection(400, "invalid-request");
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw rejection(400, "invalid-request");
  return parsed.data as z.infer<T>;
};

const bytes = (body: ReadableStream<Uint8Array>, headers: Record<string, string>) =>
  new Response(body, {
    status: 200,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });

const documentFormat = (request: Request, modern: boolean) => {
  const marker = request.headers.get(syncDocumentFormatHeader);
  if (marker !== null && (marker !== "2" || !modern)) throw rejection(400, "invalid-request");
  return marker === "2" ? (2 as const) : (1 as const);
};

const documentOperation = async (
  owners: RelayOwners,
  route: Extract<SyncRoute, { kind: "document" | "state" }>,
  caller: SyncCaller,
  request: Request,
  signal: AbortSignal,
) => {
  const { documents } = owners.sync;
  const { limits } = owners;
  const space = { projectKey: projectKey(caller.accountId, route.projectId), spaceOwner: route.spaceOwner };
  const modern = request.headers.get(syncProtocolHeader) === String(recordsSyncProtocolVersion);
  const format = documentFormat(request, modern);
  const address = { ...space, format, documentId: route.documentId };
  if (route.kind === "state") {
    const state = await documents.readState(address, route.stateId, signal);
    if (!state) throw rejection(404, "not-found");
    return bytes(state.body, { "pstdio-byte-length": String(state.state.byteLength) });
  }
  if (route.operation === "updates") {
    const envelope = await readJson(request, updateEnvelopeSchema, jsonBound(limits.maxUpdateBytes), signal);
    return relayResponse(await documents.appendUpdate(address, caller, envelope, signal, modern));
  }
  if (route.operation === "state") {
    const bound = jsonBound(limits.maxStateBytes + limits.maxSummaryBytes);
    const envelope = await readJson(request, stateEnvelopeSchema, bound, signal);
    return relayResponse(await documents.replaceState(address, caller, envelope, signal));
  }
  const { after } = await readJson(request, readRequestSchema, jsonBound(0), signal);
  return relayResponse(await documents.read(address, after, signal));
};

export const handleSyncOperation = async (
  owners: RelayOwners,
  route: Exclude<SyncRoute, { kind: "live" | "cutover" }>,
  caller: SyncCaller,
  request: Request,
  signal: AbortSignal = request.signal,
) => {
  const { blobs } = owners.sync;
  const records = request.headers.get(syncProtocolHeader) === String(recordsSyncProtocolVersion);
  if (route.kind === "capabilities")
    return relayResponse(
      records
        ? { protocolVersion: [...supportedSyncProtocolVersions] }
        : { protocolVersion: syncProtocolVersion, features: [syncBlobReferencesFeature] },
    );
  const space = { projectKey: projectKey(caller.accountId, route.projectId), spaceOwner: route.spaceOwner };
  if (route.kind === "document" || route.kind === "state")
    return documentOperation(owners, route, caller, request, signal);
  const address = { ...space, format: documentFormat(request, records), blobId: route.blobId };
  if (route.kind === "blob-put") {
    if (!records) throw rejection(400, "invalid-request");
    await putSingleBlob(owners, address, caller, request, signal);
    return relayResponse({});
  }
  if (route.kind === "part") {
    const sha256 = fingerprintSchema.safeParse(request.headers.get("pstdio-sha256"));
    const byteLength = Number(request.headers.get("content-length"));
    if (!sha256.success || !request.body || !Number.isSafeInteger(byteLength)) throw rejection(400, "invalid-request");
    await blobs.writePart(address, route.number, { sha256: sha256.data, byteLength, body: request.body, signal });
    return relayResponse({});
  }
  if (route.operation === "begin") {
    const input = await readJson(request, blobBeginSchema, jsonBound(0), signal);
    return relayResponse(await blobs.begin(address, caller, input, signal));
  }
  if (route.operation === "begin-manifest") {
    const input = await readJson(request, blobManifestBeginSchema, jsonBound(0), signal);
    return relayResponse(await blobs.beginManifest(address, caller, input, signal));
  }
  if (route.operation === "finish") {
    await blobs.finish(address, signal);
    return relayResponse({});
  }
  const { offset } = await readJson(request, blobReadSchema, jsonBound(0), signal);
  const blob = await blobs.read(address, offset, signal);
  return bytes(blob.body, { "pstdio-offset": String(offset), "pstdio-byte-length": String(blob.byteLength - offset) });
};
