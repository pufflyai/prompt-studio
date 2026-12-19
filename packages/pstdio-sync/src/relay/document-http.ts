import {
  blobStatusSchema,
  readResultSchema,
  type SyncRoute,
  stateResultSchema,
  syncBlobReferencesFeature,
  syncCapabilitiesSchema,
  syncDocumentFormatHeader,
  syncErrorSchema,
  syncPath,
  syncProtocolHeader,
  syncProtocolVersion,
  updateResultSchema,
} from "pstdio-sync-contracts";
import type { SyncSpace } from "../encryption";
import {
  DocumentBlobMissing,
  DocumentBlobsMissing,
  type DocumentRelay,
  DocumentUpdateTooLarge,
} from "./document-sync-types";
import { readExactResponse } from "./exact-response";
import { fetchWithBackoff, serviceAddress, serviceUrl } from "./http";
import { fetchWithInactivity } from "./inactivity-response";
import type { SubscribeDocument } from "./live";

import { ProjectUpgradedError } from "./project-upgrade";

const requestDirection = (route: SyncRoute) =>
  route.kind === "part" ||
  route.kind === "blob-put" ||
  ((route.kind === "document" || route.kind === "blob") && route.operation !== "read")
    ? "upload"
    : "download";

export const createDocumentRelay = (input: {
  subscribe?: SubscribeDocument;
  origin: string;
  space: Pick<SyncSpace, "projectId" | "spaceOwner">;
  documentId: string;
  token: () => Promise<string>;
  signal: AbortSignal;
  inactivityMs?: number;
  protocolVersion?: 1 | 2;
  documentFormat?: 1 | 2;
  bridge?: DocumentRelay["bridge"];
  progress?: (event: { phase: string; direction: "upload" | "download"; bytes?: number; blobId?: string }) => void;
}) => {
  input.subscribe?.(input.space.spaceOwner, input.documentId);
  const address = serviceAddress(input.origin);
  const space = { projectId: input.space.projectId, spaceOwner: input.space.spaceOwner };
  const request = (route: SyncRoute, init: RequestInit = {}) => {
    const signal = input.signal;
    return fetchWithBackoff(async () => {
      const headers = new Headers(init.headers);
      const direction = requestDirection(route);
      if (direction === "upload" && input.bridge?.upgraded()) throw new ProjectUpgradedError();
      const blobId = "blobId" in route ? route.blobId : undefined;
      input.progress?.({ phase: "authorizing", direction, blobId });
      headers.set("authorization", `Bearer ${await input.token()}`);
      if (input.documentFormat === 2 && route.kind === "document") headers.set(syncDocumentFormatHeader, "2");
      headers.set(syncProtocolHeader, String(input.protocolVersion ?? syncProtocolVersion));
      input.progress?.({ phase: "waiting-for-response", direction, blobId });
      const response = await fetchWithInactivity(
        serviceUrl(address, syncPath(route)),
        { ...init, headers },
        {
          signal,
          inactivityMs: input.inactivityMs ?? 30_000,
          progress: (bytes) => input.progress?.({ phase: "receiving-response", direction, bytes, blobId }),
          uploading: direction === "upload",
        },
      );
      if (route.kind === "part" && response.ok)
        input.progress?.({ phase: "uploaded-part", direction, bytes: Number(headers.get("content-length")), blobId });
      return response;
    }, signal);
  };
  const checked = async (response: Response) => {
    if (response.ok) return response;
    if (response.status === 426 && input.protocolVersion !== 2) {
      const error = syncErrorSchema.safeParse(await response.json().catch(() => undefined));
      if (error.success && error.data.error === "project-upgraded") {
        await input.bridge?.freeze();
        throw new ProjectUpgradedError();
      }
    } else await response.body?.cancel();
    throw new Error(`Document relay request failed (${response.status})`);
  };
  const post = (route: SyncRoute, body: unknown) =>
    request(route, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const document = (operation: "read" | "updates" | "state") =>
    ({ kind: "document", ...space, documentId: input.documentId, operation }) as const;
  const blob = (blobId: string, operation: "begin" | "begin-manifest" | "finish" | "read") =>
    ({ kind: "blob", ...space, blobId, operation }) as const;
  const putBlob = async (
    blobId: string,
    bytes: Uint8Array,
    operation: "begin" | "begin-manifest",
    children?: string[],
    progress?: (completedBytes: number) => void,
  ) => {
    const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    if (input.protocolVersion === 2 && operation === "begin" && bytes.length <= 8 * 1024 * 1024) {
      const response = await checked(
        await request(
          { kind: "blob-put", ...space, blobId },
          {
            method: "PUT",
            body: bytes as Uint8Array<ArrayBuffer>,
            headers: { "pstdio-sha256": sha256(bytes), "content-length": String(bytes.length) },
          },
        ),
      );
      await response.body?.cancel();
      progress?.(bytes.length);
      return;
    }
    const status = blobStatusSchema.parse(
      await (
        await checked(
          await post(blob(blobId, operation), {
            sha256: sha256(bytes),
            byteLength: bytes.length,
            ...(operation === "begin-manifest" ? { children } : {}),
          }),
        )
      ).json(),
    );
    if (status.completed) {
      progress?.(bytes.length);
      return;
    }
    for (let offset = 0, number = 1; offset < bytes.length; offset += status.partSize, number++) {
      const part = bytes.subarray(offset, offset + status.partSize);
      const hash = sha256(part);
      if (
        status.parts.some(
          (existing) => existing.number === number && existing.sha256 === hash && existing.byteLength === part.length,
        )
      ) {
        progress?.(offset + part.length);
        continue;
      }
      const response = await checked(
        await request(
          { kind: "part", ...space, blobId, number },
          {
            method: "PUT",
            body: part as Uint8Array<ArrayBuffer>,
            headers: { "pstdio-sha256": hash, "content-length": String(part.length) },
          },
        ),
      );
      await response.body?.cancel();
      progress?.(offset + part.length);
    }
    await (await checked(await post(blob(blobId, "finish"), {}))).body?.cancel();
  };

  const readBlob = async (blobId: string, offset: number) => {
    const response = await post(blob(blobId, "read"), { offset });
    if (response.status === 404) {
      await response.body?.cancel();
      throw new DocumentBlobMissing();
    }
    return (await checked(response)).body!;
  };

  const relay = {
    bridge: input.bridge,
    read: async (after) =>
      readResultSchema.parse(await (await checked(await post(document("read"), { after }))).json()),
    state: async (state) =>
      new Uint8Array(
        await (
          await checked(
            await request({
              kind: "state",
              ...space,
              documentId: input.documentId,
              stateId: state.stateId,
            }),
          )
        ).arrayBuffer(),
      ),
    update: async (update) => {
      const response = await post(document("updates"), update);
      if (response.status === 413) {
        const error = syncErrorSchema.parse(await response.json());
        if (error.error === "too-large") throw new DocumentUpdateTooLarge();
        throw new Error("Document relay rejected update");
      }
      if (response.status === 409) {
        const error = syncErrorSchema.parse(await response.json());
        if (error.error === "missing-blobs") throw new DocumentBlobsMissing(error.blobIds);
        throw new Error("Document relay rejected update");
      }
      return updateResultSchema.parse(await (await checked(response)).json());
    },
    replace: async (state) => {
      const response = await post(document("state"), state);
      if (response.status === 409) {
        const error = syncErrorSchema.parse(await response.json());
        if (error.error === "stale-state") return false;
        if (error.error === "missing-blobs") throw new DocumentBlobsMissing(error.blobIds);
        throw new Error("Document relay rejected latest state");
      }
      stateResultSchema.parse(await (await checked(response)).json());
      return true;
    },
    blobs: {
      put: (blobId, bytes, progress?: (completedBytes: number) => void) =>
        putBlob(blobId, bytes, "begin", undefined, progress),
      read: readBlob,
      get: async (blobId) => new Uint8Array(await new Response(await readBlob(blobId, 0)).arrayBuffer()),
    },
  } satisfies DocumentRelay;
  return {
    ...relay,
    async manifestBlobs() {
      const response = await request({ kind: "capabilities", projectId: space.projectId });
      if (response.status === 404) {
        await response.body?.cancel();
        throw new Error("Relay does not support blob references");
      }
      const capabilities = syncCapabilitiesSchema.parse(await (await checked(response)).json());
      if (!capabilities.features.includes(syncBlobReferencesFeature))
        throw new Error("Relay does not support blob references");
      return {
        put: (blobId: string, bytes: Uint8Array, children: string[]) =>
          putBlob(blobId, bytes, "begin-manifest", children),
        // The manifest reader supplies its validated, authenticated ciphertext extent.
        async get(blobId: string, byteLength: number) {
          const response = await post(blob(blobId, "read"), { offset: 0 });
          if (response.status === 404) {
            await response.body?.cancel();
            throw new DocumentBlobMissing();
          }
          return readExactResponse(await checked(response), byteLength);
        },
      };
    },
  };
};
