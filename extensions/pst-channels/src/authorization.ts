import type {
  AssetReference,
  CommandContext,
  ExtensionStorageApi,
  InvocationAuthority,
  InvocationSubject,
  StorageRecord,
} from "@pstdio/sdk/extensions";
import type { Delivery } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import {
  connectionDeliveryGeneration,
  type Destination,
  readConnection,
  readDelivery,
  readDestination,
  type StoredDelivery,
  save,
  schemaValue,
  stageDeliveryPayload,
} from "./store";

export type GrantSubject = InvocationSubject;
export type VerifiedAuthority = Omit<InvocationAuthority, "subject"> & { subject: InvocationSubject };
type OutboundGrant = {
  schema: 1;
  id: string;
  projectId: string;
  deviceId: string;
  issuedBy: string;
  subject: GrantSubject;
  destination: string;
  audienceRevision: string | null;
  teamId: string;
  channelId: string;
  expiresAt: number;
  revokedAt: number | null;
  maxDeliveries: number;
  reservations: string[];
};
type GrantInput = Pick<OutboundGrant, "subject" | "destination" | "expiresAt" | "maxDeliveries">;
type SendInput = { grantId: string; destination: string; key: string; text: string | (() => Promise<string>) };

export const channelError = (code: string, message: string) => Object.assign(new Error(message), { code });
const denied = () =>
  channelError("access_denied", "This task does not have an active grant for this Slack destination.");
export const maxGrantDeliveries = 50;
export const maxGrantMinutes = 24 * 60;
const aliasPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const receiptKey = /^[-_.:a-zA-Z0-9]{1,128}$/;
const grantKey = /^[a-f0-9-]{36}$/;

export const supportsTaskAuthority = (ctx: CommandContext) => ctx.invocation.authority?.version === 1;

export const requireTaskAuthority = (ctx: CommandContext) => {
  const authority = ctx.invocation.authority;
  if (authority?.version !== 1) {
    throw channelError("capability_unavailable", "This host does not provide verified Slack task authorization.");
  }
  if (!authority.subject || authority.projectId !== ctx.projectId) throw denied();
  return { ...authority, subject: authority.subject };
};

export const ownerPrincipal = (authority: VerifiedAuthority) => {
  if (authority.subject.kind !== "human") throw denied();
  return authority.subject.principalId;
};

const subjectMatches = (a: GrantSubject, b: GrantSubject) => {
  if (a.kind === "human") return b.kind === a.kind && a.principalId === b.principalId;
  if (a.deviceId !== ("deviceId" in b ? b.deviceId : undefined)) return false;
  if (a.kind === "session-request") {
    return b.kind === a.kind && a.sessionId === b.sessionId && a.requestId === b.requestId;
  }
  return b.kind === a.kind && a.runId === b.runId && a.commandRef === b.commandRef;
};

const readGrant = async (storage: ExtensionStorageApi, id: string) => {
  if (!grantKey.test(id)) throw denied();
  const record = await storage.records.read(storage.records.id(`grant/${id}`));
  return { record, value: schemaValue<OutboundGrant>(record) };
};
const deliveryId = (grantId: string, slot: number) => `${grantId}.${slot + 1}`;
const activeGrant = (grant: OutboundGrant, now: number) => grant.revokedAt === null && grant.expiresAt > now;
const commitSucceeded = (outcome: { state: string } | null) =>
  outcome?.state === "saved-locally" || outcome?.state === "synced";
const compare = ({ recordId, revision }: StorageRecord) => ({ recordId, expectedRevision: revision });

export const issueOutboundGrant = async (
  storage: ExtensionStorageApi,
  authority: VerifiedAuthority,
  input: GrantInput,
  now = Date.now(),
) => {
  const issuedBy = ownerPrincipal(authority);
  if (
    !Number.isInteger(input.maxDeliveries) ||
    input.maxDeliveries < 1 ||
    input.maxDeliveries > maxGrantDeliveries ||
    !Number.isFinite(input.expiresAt) ||
    input.expiresAt <= now ||
    input.expiresAt > now + maxGrantMinutes * 60_000
  ) {
    throw channelError("invalid_grant", "Choose between 1 and 50 deliveries and an expiry within 24 hours.");
  }
  if (
    input.subject.kind === "human"
      ? input.subject.principalId !== issuedBy
      : input.subject.deviceId !== authority.deviceId
  ) {
    throw denied();
  }
  if (!aliasPattern.test(input.destination)) throw denied();
  const { value: connection } = await readConnection(storage);
  const { value: destination } = await readDestination(storage, input.destination);
  if (
    !connection ||
    connection.deviceId !== authority.deviceId ||
    !destination ||
    destination.teamId !== connection.teamId
  ) {
    throw denied();
  }

  const id = storage.ids.create();
  const grant: OutboundGrant = {
    ...input,
    schema: 1,
    id,
    projectId: authority.projectId,
    deviceId: authority.deviceId,
    issuedBy,
    audienceRevision: destination.audienceRevision ?? null,
    teamId: destination.teamId,
    channelId: destination.channelId,
    revokedAt: null,
    reservations: [],
  };
  // Preallocate a bounded set of record addresses. The host can conditionally
  // compare existing records, so admission can atomically claim the slot and quota.
  const slots = Array.from({ length: grant.maxDeliveries }, (_, slot) => ({
    recordId: storage.records.id(`delivery/${deliveryId(id, slot)}`),
    replace: { schema: 1, available: true },
  }));
  const outcome = await storage.records.commit({
    operationId: storage.ids.create(),
    edits: [{ recordId: storage.records.id(`grant/${id}`), replace: grant }, ...slots],
  });
  if (!commitSucceeded(outcome)) throw denied();
  return grant;
};

export const revokeOutboundGrant = async (
  storage: ExtensionStorageApi,
  authority: VerifiedAuthority,
  id: string,
  now = Date.now(),
) => {
  const principalId = ownerPrincipal(authority);
  for (let attempt = 0; attempt < 8; attempt++) {
    const { record, value: grant } = await readGrant(storage, id);
    if (
      !grant ||
      grant.issuedBy !== principalId ||
      grant.projectId !== authority.projectId ||
      grant.deviceId !== authority.deviceId
    ) {
      throw denied();
    }
    if (grant.revokedAt !== null || (await save(storage, record, { ...grant, revokedAt: now }))) return;
  }
  throw channelError("stale_revision", "The grant changed while revoking it. Try again.");
};

const checkAdmission = (
  grant: OutboundGrant | undefined,
  authority: VerifiedAuthority,
  input: SendInput,
  now: number,
) => {
  if (
    !grant ||
    grant.projectId !== authority.projectId ||
    grant.deviceId !== authority.deviceId ||
    grant.destination !== input.destination ||
    !subjectMatches(grant.subject, authority.subject)
  )
    throw denied();

  const replay = grant.reservations.indexOf(input.key);
  if (replay >= 0) return { grant, replay };
  if (!activeGrant(grant, now)) throw denied();
  if (grant.reservations.length >= grant.maxDeliveries) {
    throw channelError("quota_exhausted", "This Slack grant has used all its delivery reservations.");
  }
  return { grant, replay };
};

const sameDestination = (grant: OutboundGrant, destination: Destination | undefined) =>
  destination &&
  (destination.audienceRevision ?? null) === grant.audienceRevision &&
  destination.teamId === grant.teamId &&
  destination.channelId === grant.channelId;

const readAdmissionTarget = async (storage: ExtensionStorageApi, grant: OutboundGrant) => {
  const connection = await readConnection(storage);
  if (!connection.value?.desired || connection.value.runId === null || connection.value.deviceId !== grant.deviceId) {
    throw channelError("connection_disabled", "Start the Slack connection before submitting a delivery.");
  }
  const destination = await readDestination(storage, grant.destination);
  if (!sameDestination(grant, destination.value) || connection.value.teamId !== grant.teamId) throw denied();
  return { connection: connection.value, compared: [compare(connection.record), compare(destination.record)] };
};

const replayDelivery = async (storage: ExtensionStorageApi, id: string, payloadDigest: string) => {
  const current = (await readDelivery(storage, id)).value;
  if (!current || current.payloadDigest !== payloadDigest) {
    throw channelError("idempotency_conflict", "This delivery key already belongs to a different message.");
  }
  return current;
};

export const admitAuthorizedDelivery = async (
  storage: ExtensionStorageApi,
  authority: VerifiedAuthority,
  input: SendInput,
  fixedTime?: number,
) => {
  if (!aliasPattern.test(input.destination) || !receiptKey.test(input.key)) {
    throw channelError("invalid_delivery", "Use a saved destination alias and a delivery key of up to 128 characters.");
  }
  let text: string | undefined;
  let asset: AssetReference | undefined;
  for (let attempt = 0; attempt < 8; attempt++) {
    const { record, value } = await readGrant(storage, input.grantId);
    const { grant, replay } = checkAdmission(value, authority, input, fixedTime ?? Date.now());
    text ??= typeof input.text === "string" ? input.text : await input.text();
    if (!text.trim() || text.length > maxSlackMessageLength) {
      throw channelError("invalid_delivery", "Enter a Slack message with at most 3,000 characters.");
    }
    const payloadDigest = Bun.CryptoHasher.hash("sha256", text, "hex");
    if (replay >= 0) return replayDelivery(storage, deliveryId(grant.id, replay), payloadDigest);
    const { connection, compared } = await readAdmissionTarget(storage, grant);

    const id = deliveryId(grant.id, grant.reservations.length);
    const slot = await readDelivery(storage, id);
    if (slot.value) continue;
    asset ??= await stageDeliveryPayload(storage, text);
    const now = fixedTime ?? Date.now();
    if (!activeGrant(grant, now)) throw denied();
    const delivery: StoredDelivery = {
      schema: 1,
      id,
      revision: 1,
      destination: grant.destination,
      target: {
        teamId: grant.teamId,
        channelId: grant.channelId,
        generation: connectionDeliveryGeneration(connection),
      },
      grantId: grant.id,
      payloadDigest,
      grantRevision: record.revision,
      grantSubject: grant.subject,
      status: "queued",
      attempts: 0,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: now,
    };
    const outcome = await storage.records.commitIfCurrent({
      operationId: storage.ids.create(),
      edits: [
        { ...compare(record), set: { "/reservations": [...grant.reservations, input.key] } },
        { ...compare(slot.record), replace: delivery, asset },
        ...compared.map((record) => ({ ...record, set: {} })),
      ],
    });
    if (commitSucceeded(outcome)) return delivery;
  }
  throw channelError("stale_revision", "The Slack authorization changed. Retry with the same delivery key.");
};

export const deliveryGrantAllows = async (
  storage: ExtensionStorageApi,
  delivery: Delivery,
  projectId: string,
  deviceId: string,
  fixedTime?: number,
) => {
  if (!delivery.grantSubject || !delivery.grantRevision) return false;
  const { value: destination } = await readDestination(storage, delivery.destination);
  const { value: grant } = await readGrant(storage, delivery.grantId);
  if (
    !destination ||
    !grant ||
    grant.projectId !== projectId ||
    grant.deviceId !== deviceId ||
    !subjectMatches(grant.subject, delivery.grantSubject) ||
    grant.destination !== delivery.destination ||
    grant.teamId !== delivery.target.teamId ||
    grant.channelId !== delivery.target.channelId
  )
    return false;
  const slot = Number(delivery.id.slice(grant.id.length + 1)) - 1;
  if (!Number.isInteger(slot) || delivery.id !== deliveryId(grant.id, slot) || !grant.reservations[slot]) return false;
  return !!sameDestination(grant, destination) && activeGrant(grant, fixedTime ?? Date.now());
};

export const requireDeliverySubject = async (
  storage: ExtensionStorageApi,
  delivery: Delivery | undefined,
  authority: VerifiedAuthority,
) => {
  if (
    !delivery?.grantSubject ||
    !subjectMatches(delivery.grantSubject, authority.subject) ||
    !(await deliveryGrantAllows(storage, delivery, authority.projectId, authority.deviceId))
  )
    throw denied();
};

// A short command can omit a grant only when there is one unambiguous,
// current authorization for this exact task and audience.
export async function grantForTask(storage: ExtensionStorageApi, authority: VerifiedAuthority, destination: string) {
  if (!aliasPattern.test(destination)) throw denied();
  const { value: target } = await readDestination(storage, destination);
  if (!target) throw denied();
  let match: string | undefined;
  let cursor: string | undefined;
  const now = Date.now();
  do {
    const page = await storage.records.query({
      index: "grants",
      where: {
        all: [
          { field: "destination", op: "eq", value: destination },
          { field: "expiresAt", op: "gt", value: now },
          { field: "subject", op: "eq", value: authority.subject.kind },
        ],
      },
      fields: ["id"],
      limit: 50,
      cursor,
    });
    for (const { fields } of page.records) {
      const { value: g } = await readGrant(storage, String(fields.id));
      if (
        !g ||
        !activeGrant(g, now) ||
        g.deviceId !== authority.deviceId ||
        g.projectId !== authority.projectId ||
        !sameDestination(g, target) ||
        !subjectMatches(g.subject, authority.subject)
      )
        continue;
      if (match) throw channelError("ambiguous_grant", "Multiple grants apply. Specify --authorization-grant.");
      match = g.id;
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  if (!match) throw denied();
  return match;
}
