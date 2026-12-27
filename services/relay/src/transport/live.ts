import type { ServerWebSocket } from "bun";
import {
  type LiveClientMessage,
  type LiveServerMessage,
  liveClientMessageSchema,
  liveProtocolVersion,
  resourceLivePrefix,
} from "pst-sync-contracts";
import type { RelayLimits } from "../limits";
import type { DocumentChange } from "../storage/documents";
import { relayDeviceKey } from "./authorization";
import { createLiveAdmission } from "./live-admission";
import { createLiveCalls, liveKey } from "./live-calls";
import type { RateLimit } from "./rate-limit";

type Socket = Pick<ServerWebSocket, "send" | "close"> & Partial<Pick<ServerWebSocket, "getBufferedAmount">>;
export interface LiveIdentity {
  projectKey: string;
  accountId: string;
  userId?: string;
  deviceId: string;
  expiresAt: string;
}
interface LiveConnection extends LiveIdentity {
  subscriptions: Set<string>;
  resources: Set<string>;
  followers: Map<string, boolean>;
  discovery: Set<string | null>;
  registrations: Set<string>;
  send(message: LiveServerMessage): void;
  close(code?: number): void;
}
const userOf = (connection: LiveIdentity) => connection.userId ?? connection.accountId;
const sameDevice = (first: LiveIdentity, second: LiveIdentity) =>
  first.deviceId === second.deviceId && userOf(first) === userOf(second);
const canRead = (connection: LiveIdentity, spaceOwner: string | null) =>
  spaceOwner === null || spaceOwner === userOf(connection);

const parse = (data: string | Buffer, limits: RelayLimits, identity: LiveIdentity) => {
  if (typeof data !== "string" || Buffer.byteLength(data) > limits.maxLiveMessageBytes * 2 + 4096) return 1009;
  let input: unknown;
  try {
    input = JSON.parse(data);
  } catch {
    return 1008;
  }
  const parsed = liveClientMessageSchema.safeParse(input);
  if (!parsed.success) return 1008;
  const message = parsed.data;
  if ("spaceOwner" in message && !canRead(identity, message.spaceOwner)) return 1008;
  if ("payload" in message && Buffer.byteLength(message.payload, "base64") > limits.maxLiveMessageBytes) return 1009;
  return message;
};

const subscriptionsFor = (connection: LiveConnection, topic: string) =>
  topic.startsWith(resourceLivePrefix) ? connection.resources : connection.subscriptions;

const publish = (
  connection: LiveConnection,
  readers: Set<LiveConnection>,
  message: Extract<LiveClientMessage, { type: "publish" }>,
) => {
  const key = liveKey(message.spaceOwner, message.topic);
  for (const reader of readers)
    if (
      reader !== connection &&
      canRead(reader, message.spaceOwner) &&
      subscriptionsFor(reader, message.topic).has(key)
    )
      reader.send({
        ...message,
        type: "event",
        deviceId: connection.deviceId,
        ...(message.topic.startsWith(resourceLivePrefix) ? { personId: userOf(connection) } : {}),
      });
};

/** Connection-owned state only. No persisted payloads, delivery queues or heartbeat polling (R31). */
type LiveAccess = (projectKey: string, dispatch: () => void) => Promise<void>;

export const createLiveHub = (limits: RelayLimits, allow: RateLimit, access?: LiveAccess) => {
  const projects = new Map<string, Set<LiveConnection>>();
  const members = (project: string) => projects.get(project) ?? new Set<LiveConnection>();
  const calls = createLiveCalls(limits.maxLiveCalls, members);
  const notify = (project: string) => {
    for (const follower of members(project)) {
      for (const [key, previous] of follower.followers) {
        const [spaceOwner, topic] = JSON.parse(key);
        const active = [...members(project)].some(
          (reader) => !sameDevice(reader, follower) && subscriptionsFor(reader, topic).has(key),
        );
        if (active === previous) continue;
        follower.followers.set(key, active);
        follower.send({ type: "subscribers", spaceOwner, topic, active });
      }
    }
  };
  const retire = (projectKey: string) => {
    for (const connection of members(projectKey)) connection.close(1008);
  };
  const deliver = (projectKey: string, dispatch: () => void) => {
    if (!access) return dispatch();
    void access(projectKey, dispatch).catch(() => retire(projectKey));
  };
  return {
    stats() {
      let connections = 0;
      let subscriptions = 0;
      for (const group of projects.values())
        for (const connection of group) {
          connections++;
          subscriptions += connection.subscriptions.size + connection.resources.size;
        }
      return { connections, subscriptions };
    },
    retire,
    closeAll() {
      for (const group of projects.values()) for (const connection of group) connection.close();
    },
    changed({ projectKey, spaceOwner, documentId, lastSequence, stateId, created }: DocumentChange) {
      if (!projects.has(projectKey)) return;
      deliver(projectKey, () => {
        const key = liveKey(spaceOwner, documentId);
        for (const connection of members(projectKey))
          if (
            canRead(connection, spaceOwner) &&
            (connection.subscriptions.has(key) || (created && connection.discovery.has(spaceOwner)))
          )
            connection.send({
              type: connection.subscriptions.has(key) ? "changed" : "discovered",
              spaceOwner,
              documentId,
              lastSequence,
              stateId,
            });
      });
    },
    connect(identity: LiveIdentity) {
      let socket: Socket | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;
      const close = (code = 1000) => {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        const group = projects.get(identity.projectKey);
        group?.delete(connection);
        if (group?.size === 0) projects.delete(identity.projectKey);
        calls.close(connection);
        notify(identity.projectKey);
        socket?.close(code, code === 1008 ? "Live message refused" : "Live connection ended");
      };
      const connection: LiveConnection = {
        ...identity,
        subscriptions: new Set(),
        resources: new Set(),
        followers: new Map(),
        discovery: new Set(),
        registrations: new Set(),
        close,
        send(message) {
          if (message.type === "event" && message.topic.startsWith(resourceLivePrefix)) {
            if (!stopped && socket && !socket.getBufferedAmount?.()) socket.send(JSON.stringify(message));
            return;
          }
          // A slow consumer reconnects and reads documents; no payload queue is retained.
          if (!stopped && socket && socket.send(JSON.stringify(message)) <= 0) close(1013);
        },
      };
      const deviceId = relayDeviceKey(identity.accountId, identity.userId, identity.deviceId);
      const admit = createLiveAdmission({ limits, allow, deviceId, send: connection.send, close });
      const expiry = new Date(identity.expiresAt).getTime();
      const scheduleExpiry = () => {
        if (stopped) return;
        if (Date.now() >= expiry) return close(1008);
        timer = setTimeout(scheduleExpiry, Math.min(expiry - Date.now(), 2_147_483_647));
      };
      const bound = () => {
        if (
          connection.subscriptions.size +
            connection.followers.size +
            connection.registrations.size +
            connection.discovery.size >
          limits.maxLiveSubscriptions
        )
          close(1013);
      };
      // Resource slots are independently bounded by the maximum number of host views.
      // Document admission can race a delayed resource unsubscribe without consuming its slot.
      const resourceFull = (message: LiveClientMessage) =>
        message.type === "subscribe" &&
        message.topic.startsWith(resourceLivePrefix) &&
        connection.resources.size >= Math.min(64, limits.maxLiveSubscriptions) &&
        !connection.resources.has(liveKey(message.spaceOwner, message.topic));
      const topicMessage = (message: Extract<LiveClientMessage, { topic: string }>) => {
        const key = liveKey(message.spaceOwner, message.topic);
        const subscriptions = subscriptionsFor(connection, message.topic);
        if (message.type === "subscribe") subscriptions.add(key);
        if (message.type === "unsubscribe") subscriptions.delete(key);
        if (message.type === "unfollow") connection.followers.delete(key);
        if (message.type === "follow") {
          const active = [...members(identity.projectKey)].some(
            (reader) => !sameDevice(reader, identity) && subscriptionsFor(reader, message.topic).has(key),
          );
          connection.followers.set(key, active);
          connection.send({ type: "subscribers", spaceOwner: message.spaceOwner, topic: message.topic, active });
        }
        if (message.type === "publish") publish(connection, members(identity.projectKey), message);
        if (message.type === "subscribe" || message.type === "unsubscribe") notify(identity.projectKey);
      };
      const dispatch = (message: LiveClientMessage) => {
        if ("topic" in message) topicMessage(message);
        else if (message.type === "discover" || message.type === "undiscover") {
          if (message.type === "discover") connection.discovery.add(message.spaceOwner);
          else connection.discovery.delete(message.spaceOwner);
        } else if (message.type === "register" || message.type === "unregister") {
          const key = liveKey(message.spaceOwner, message.procedure);
          if (message.type === "register") connection.registrations.add(key);
          else connection.registrations.delete(key);
        } else if (!calls.message(connection, message)) close(1008);
        bound();
      };
      // Maintain delivery order on a socket and bound messages awaiting the database fence.
      const ordered = { queued: 0, tail: Promise.resolve() };
      const disposable = { queued: 0, tail: Promise.resolve() };
      const dispatchAdmitted = (action: () => void, queue = ordered) => {
        if (!access) return action();
        if (queue.queued >= limits.requestBurst) return close(1013);
        queue.queued++;
        queue.tail = queue.tail
          .then(async () => {
            if (!stopped)
              await access(identity.projectKey, () => {
                if (Date.now() >= expiry) return close(1008);
                if (!stopped) action();
              });
          })
          .catch(() => close(1008))
          .finally(() => {
            queue.queued--;
          });
      };
      const defer = (message: LiveClientMessage) => {
        if ("requestId" in message && message.requestId)
          connection.send({ type: "control-result", requestId: message.requestId, retryAfterMs: 250 });
      };
      const routeMessage = (message: LiveClientMessage) => {
        const requestId = "requestId" in message ? message.requestId : undefined;
        const resource = "topic" in message && message.topic.startsWith(resourceLivePrefix);
        if (resource && disposable.queued >= Math.ceil(limits.requestBurst / 2)) {
          return defer(message);
        }
        dispatchAdmitted(
          () => {
            if (!admit(message)) return;
            if (resourceFull(message)) return defer(message);
            dispatch(message);
            if (requestId && !stopped) connection.send({ type: "control-result", requestId, retryAfterMs: 0 });
          },
          resource ? disposable : ordered,
        );
      };
      const group = members(identity.projectKey);
      group.add(connection);
      projects.set(identity.projectKey, group);
      return {
        open(connected: Socket) {
          socket = connected;
          if (stopped) return connected.close(1011, "Live connection ended");
          // Renewals replace the old device connection before accepting traffic.
          dispatchAdmitted(() => {
            for (const previous of members(identity.projectKey))
              if (previous !== connection && sameDevice(previous, identity)) previous.close();
            scheduleExpiry();
            connection.send({ type: "ready", protocolVersion: liveProtocolVersion });
          });
        },
        message(data: string | Buffer) {
          if (stopped) return;
          if (Date.now() >= expiry) return close(1008);
          const message = parse(data, limits, identity);
          if (typeof message === "number") return close(message);
          routeMessage(message);
        },
        close,
      };
    },
  };
};
export type LiveHub = ReturnType<typeof createLiveHub>;
