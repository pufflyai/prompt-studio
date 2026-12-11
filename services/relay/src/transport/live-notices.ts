import {
  inlineUpdateMaxBytes,
  type LiveProtocolVersion,
  type LiveServerMessage,
  type StoredUpdate,
} from "pstdio-sync-contracts";
import type { RelayLimits } from "../limits";
import type { DocumentChange } from "../storage/documents";
import { liveKey } from "./live-calls";

interface Reader {
  accountId: string;
  userId?: string;
  protocolVersion?: LiveProtocolVersion;
  subscriptions: Set<string>;
  discovery: Set<string | null>;
  send(message: LiveServerMessage | string): void;
}
type Metadata = Omit<DocumentChange, "update">;
type Access = (projectKey: string, dispatch: () => void) => Promise<void>;
const frame = (change: Metadata, update: StoredUpdate, limit: number) => {
  if (Buffer.byteLength(update.payload, "base64") > limit) return undefined;
  try {
    const encoded = JSON.stringify({
      type: "changed",
      spaceOwner: change.spaceOwner,
      documentId: change.documentId,
      lastSequence: change.lastSequence,
      stateId: change.stateId,
      update,
    });
    return Buffer.byteLength(encoded) <= limit ? encoded : undefined;
  } catch {
    return undefined;
  }
};

const sendNotice = (reader: Reader, key: string, change: Metadata, inline: string | undefined) => {
  const { spaceOwner, documentId, lastSequence, stateId, created } = change;
  if (spaceOwner !== null && spaceOwner !== (reader.userId ?? reader.accountId)) return;
  if (reader.subscriptions.has(key)) {
    reader.send(
      reader.protocolVersion === 3 && inline
        ? inline
        : { type: "changed", spaceOwner, documentId, lastSequence, stateId },
    );
  } else if (created && reader.discovery.has(spaceOwner)) {
    reader.send({ type: "discovered", spaceOwner, documentId, lastSequence, stateId });
  }
};

/** A permission fence may stall. Keep at most one bounded optional frame across this hub. */
export const createDocumentNotices = (
  limits: RelayLimits,
  members: (project: string) => ReadonlySet<Reader>,
  retire: (project: string) => void,
  access?: Access,
) => {
  let pending = false;
  const dispatch = (change: Metadata, inline: string | undefined) => {
    const release = () => {
      if (inline) pending = false;
    };
    const send = () => {
      const key = liveKey(change.spaceOwner, change.documentId);
      for (const reader of members(change.projectKey)) sendNotice(reader, key, change, inline);
    };
    if (!access) {
      try {
        send();
      } finally {
        release();
      }
      return;
    }
    try {
      void access(change.projectKey, send)
        .catch(() => retire(change.projectKey))
        .finally(release);
    } catch {
      release();
      retire(change.projectKey);
    }
  };
  return ({ update, ...metadata }: DocumentChange) => {
    if (!members(metadata.projectKey).size) return;
    const inline =
      !pending && update
        ? frame(metadata, update, Math.min(inlineUpdateMaxBytes, limits.maxLiveMessageBytes))
        : undefined;
    if (inline) pending = true;
    // This separate dispatch scope never retains a discarded update behind the async fence.
    dispatch(metadata, inline);
  };
};
