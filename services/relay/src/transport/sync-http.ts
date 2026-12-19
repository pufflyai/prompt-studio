import type { ReportFailure } from "pstdio-service-telemetry";
import {
  liveProtocolHeader,
  liveProtocolVersion,
  recordsSyncProtocolVersion,
  type SyncError,
  type SyncRoute,
  supportedLiveProtocolVersions,
  supportedSyncProtocolVersions,
  syncProtocolHeader,
  syncProtocolVersion,
  syncRoute,
} from "pstdio-sync-contracts";
import { projectKey, type SyncCaller, SyncRejection } from "../storage/accounts";
import { relayDeviceKey, verifyBearer } from "./authorization";
import type { RelayOwners } from "./owners";
import { relayResponse } from "./responses";
import type { RelaySocket } from "./sockets";
import { handleSyncOperation } from "./sync-operations";

type RelayUpgrade = (request: Request, socket: RelaySocket) => boolean;

export const syncFailure = (
  status: number,
  error: Extract<SyncError, { error: string }>["error"],
  headers?: Record<string, string>,
) => relayResponse({ error }, status, headers);

const denied = () => syncFailure(401, "unauthorized", { "www-authenticate": 'Bearer realm="relay"' });

const methodFor = (route: SyncRoute) => {
  if (route.kind === "part" || route.kind === "blob-put") return "PUT";
  if (route.kind === "state" || route.kind === "live" || route.kind === "capabilities") return "GET";
  return "POST";
};

const transportFailure = (
  route: SyncRoute,
  report: ReportFailure,
  signal: AbortSignal,
  expiry: AbortSignal | undefined,
  error: unknown,
) => {
  if (error instanceof SyncRejection) return relayResponse(error.body, error.status);
  if (expiry?.aborted) return denied();
  if (!signal.aborted) report(failures[route.kind]);
  return syncFailure(503, "unavailable");
};

const isWrite = (route: SyncRoute) =>
  route.kind === "part" ||
  route.kind === "blob-put" ||
  ((route.kind === "blob" || route.kind === "document") && route.operation !== "read");

const failures: Record<SyncRoute["kind"], Parameters<ReportFailure>[0]> = {
  cutover: "sync_document_failed",
  document: "sync_document_failed",
  state: "sync_document_failed",
  blob: "asset_operation_failed",
  part: "asset_operation_failed",
  "blob-put": "asset_operation_failed",
  live: "sync_subscription_failed",
  capabilities: "sync_document_failed",
};

const upgradeLive = (
  owners: RelayOwners,
  upgrade: RelayUpgrade,
  request: Request,
  identity: Parameters<RelayOwners["live"]["connect"]>[0],
) => {
  const protocolVersion = supportedLiveProtocolVersions.find(
    (version) => request.headers.get(liveProtocolHeader) === String(version),
  );
  if (!protocolVersion)
    return relayResponse(
      {
        error: "protocol-unsupported",
        supported: [...supportedLiveProtocolVersions],
        message: "Update Prompt Studio or the relay to use the live channel.",
      },
      426,
      { [liveProtocolHeader]: String(liveProtocolVersion) },
    );
  const socket = owners.live.connect({ ...identity, protocolVersion });
  if (upgrade(request, socket)) return;
  socket.close();
  return relayResponse({ error: "invalid-request" }, 426, { upgrade: "websocket" });
};

const canAccessRoute = (
  route: SyncRoute,
  identity: Awaited<ReturnType<RelayOwners["verifyAccess"]>>,
  userId: string,
) => {
  // Old team leases without publication metadata cannot write shared documents.
  // Member grants may restrict extension publication independently of project membership.
  if (route.kind === "cutover") return userId === identity.accountId || !!identity.publication;
  if ("spaceOwner" in route && route.spaceOwner !== null) return route.spaceOwner === userId;
  if (route.kind !== "document" || route.operation === "read" || userId === identity.accountId) return true;
  return (
    !!identity.publication &&
    (identity.publication.canWrite || !identity.publication.documents.includes(route.documentId))
  );
};

/** The blind sync protocol (PRD 0014). Every request names its protocol version and is checked from metadata alone. */
export const handleSyncRequest = async (
  owners: RelayOwners,
  upgrade: RelayUpgrade,
  request: Request,
  report: ReportFailure,
) => {
  const url = new URL(request.url);
  const route = syncRoute(url.pathname);
  if (!route) return syncFailure(404, "not-found");
  if (url.search) return syncFailure(400, "invalid-request");
  if (!supportedSyncProtocolVersions.some((version) => request.headers.get(syncProtocolHeader) === String(version)))
    return relayResponse(
      {
        error: "protocol-unsupported",
        supported: [...supportedSyncProtocolVersions],
        message: "This Prompt Studio version cannot sync with this relay. Update Prompt Studio or the relay.",
      },
      426,
      { [syncProtocolHeader]: String(syncProtocolVersion) },
    );
  const method = methodFor(route);
  if (request.method !== method) return syncFailure(405, "method-not-allowed", { allow: method });
  const identity = await verifyBearer(owners, request, route.projectId);
  if (!identity) return denied();
  // Previously issued personal-account tokens use the account ID as their private-space owner.
  const userId = identity.userId ?? identity.accountId;
  if (!canAccessRoute(route, identity, userId)) return syncFailure(403, "forbidden");
  if (!owners.allow(relayDeviceKey(identity.accountId, identity.userId, identity.environmentId)))
    return syncFailure(429, "rate-limited", { "retry-after": "1" });
  const key = projectKey(identity.accountId, route.projectId);
  const caller: SyncCaller = { accountId: identity.accountId, deviceId: identity.environmentId };
  const remaining = Date.parse(identity.expiresAt) - Date.now();
  if (!(remaining > 0)) return denied();
  const expiry = route.kind !== "live" && userId !== identity.accountId ? AbortSignal.timeout(remaining) : undefined;
  const signal = expiry ? AbortSignal.any([request.signal, expiry]) : request.signal;
  try {
    if (route.kind === "live") {
      await owners.sync.projectNotices.ready();
      return await owners.sync.projectAccess.response(key, request.signal, async () =>
        upgradeLive(owners, upgrade, request, { ...caller, userId, projectKey: key, expiresAt: identity.expiresAt }),
      );
    }
    if (route.kind === "cutover") {
      if (request.headers.get(syncProtocolHeader) !== String(recordsSyncProtocolVersion))
        return syncFailure(400, "invalid-request");
      return relayResponse(await owners.sync.cutover(key, identity.accountId, userId, signal));
    }
    const handle = () => handleSyncOperation(owners, route, caller, request, signal);
    if (isWrite(route)) return await handle();
    return await owners.sync.projectAccess.response(key, signal, handle);
  } catch (error) {
    return transportFailure(route, report, signal, expiry, error);
  }
};
