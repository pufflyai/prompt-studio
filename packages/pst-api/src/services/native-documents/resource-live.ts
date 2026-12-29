import { isDeepStrictEqual } from "node:util";
import {
  type ResourceLiveDefinition,
  type ResourceLiveFrame,
  type ResourceLiveMessage,
  type ResourceLiveResult,
  type ResourceLiveUpdate,
  type ResourceLiveValue,
  resourceLiveMessageSchema,
  validResourceMessage,
} from "pst-api-contracts";
import type { ResourceParticipant } from "pst-api-contracts/extension-kernel";
import { openParticipantView, participantIdentity } from "../account/participant-identity";
import { createLiveBudget } from "./resource-live-budget";

type Channel = { available(): boolean; send(frame: ResourceLiveFrame): Promise<boolean>; close(): void };
type Connect = (
  resource: string,
  receive: (frame: ResourceLiveFrame, personId: string, deviceId: string) => void,
  ready: () => void,
) => Promise<Channel>;
interface View {
  participant: ResourceParticipant;
  viewId: string;
  state: ResourceLiveValue | null;
  receive(update: ResourceLiveUpdate): void;
  shared?: ResourceLiveValue | null;
  close(): void;
  dirty: boolean;
  sent: number;
}
interface Remote {
  participant: ResourceParticipant;
  viewId: string;
  state: ResourceLiveValue | null;
  seen: number;
}
interface Room {
  resource: string;
  definition: ResourceLiveDefinition;
  views: Map<string, View>;
  peers: Map<string, Remote>;
  received: Map<string, { state: number; event: number; seen: number; left: boolean }>;
  admitted: ReturnType<typeof Promise.withResolvers<void>>;
  sequence: number;
  channel: Promise<Channel>;
  localFlush?: ReturnType<typeof setTimeout>;
  leaves: Set<Promise<boolean>>;
}
interface Project {
  received: Room["received"];
  rooms: Map<string, Room>;
  connect: Connect;
}
const snapshot = (room: Room, self: View): ResourceLiveUpdate => {
  const people = new Map<string, Extract<ResourceLiveUpdate, { kind: "snapshot" }>["people"][number]>();
  const add = (
    { personId, deviceId, displayName }: ResourceParticipant,
    viewId: string,
    state: ResourceLiveValue | null,
  ) => {
    const person = people.get(personId) ?? {
      personId,
      displayName,
      views: [],
      self: personId === self.participant.personId ? (true as const) : undefined,
    };
    person.views.push({ deviceId, viewId, state });
    people.set(personId, person);
  };
  for (const peer of room.peers.values()) add(peer.participant, peer.viewId, peer.state);
  for (const view of room.views.values())
    if (view !== self && view.shared !== undefined) add(view.participant, view.viewId, view.shared);
  return { kind: "snapshot", people: [...people.values()] };
};
const refresh = (room: Room, except?: View) => {
  for (const view of room.views.values())
    if (view !== except && view.shared !== undefined) view.receive(snapshot(room, view));
};
const retire = (room: Room) => {
  clearTimeout(room.localFlush);
  for (const view of room.views.values()) view.shared = undefined;
  for (const view of room.views.values()) view.receive({ kind: "unavailable" });
};
// Coalesce siblings separately. An exhausted network budget must not freeze local views.
const updateState = (room: Room, view: View, value: View["state"]) => {
  view.state = value;
  view.dirty = true;
  if (room.views.size === 1) {
    if (view.shared !== undefined) view.shared = value;
    return;
  }
  if (room.localFlush) return;
  room.localFlush = setTimeout(() => {
    room.localFlush = undefined;
    const changed = [...room.views.values()].filter((view) => view.shared !== undefined && view.shared !== view.state);
    for (const view of changed) view.shared = view.state;
    if (changed.length) refresh(room, changed.length === 1 ? changed[0] : undefined);
  }, 32);
};
// The relay excludes the publishing connection. Deliver only to siblings present now.
const shareEvent = (room: Room, view: View, message: Extract<ResourceLiveMessage, { kind: "event" }>) => {
  const siblings = [...room.views.values()].filter((other) => other !== view && other.shared !== undefined);
  for (const sibling of siblings)
    if (room.views.has(sibling.viewId))
      sibling.receive({ ...message, sender: { ...view.participant, viewId: view.viewId } });
  return siblings.length > 0;
};
// A leave is terminal for a view ID. Keep watermarks beyond the full acceptance window.
const fresh = (room: Room, key: string, frame: ResourceLiveFrame) => {
  const { message, sequence } = frame;
  const current = room.received.get(key);
  if (current?.left || (!current && room.received.size >= 1024)) return false;
  const mark = current ?? { state: 0, event: 0, left: false, seen: 0 };
  const slot = message.kind === "event" ? "event" : "state";
  if (sequence <= mark[slot]) return false;
  mark[slot] = sequence;
  mark.left = message.kind === "leave";
  mark.seen = Date.now();
  room.received.set(key, mark);
  return true;
};
const accept = (room: Room, frame: ResourceLiveFrame, personId: string, deviceId: string) => {
  const { viewId, message, at } = frame;
  const now = Date.now();
  if (Math.abs(now - at) > 15_000) return;
  const key = JSON.stringify([room.resource, personId, deviceId, viewId]);
  if (message.kind !== "leave" && !validResourceMessage(room.definition, message)) return;
  if (!fresh(room, key, frame)) return;
  if (message.kind === "leave") {
    if (room.peers.delete(key)) refresh(room);
    return;
  }

  const participant = participantIdentity(personId, deviceId, { kind: "human" });
  if (message.kind === "event") {
    if (now - at < 3000)
      for (const view of room.views.values())
        if (frame.recipients?.includes(view.viewId)) view.receive({ ...message, sender: { ...participant, viewId } });
    return;
  }
  acceptState(room, key, { participant, viewId, state: message.value, seen: now });
};
const acceptState = (room: Room, key: string, peer: Remote) => {
  if (!room.peers.has(key)) {
    if (room.peers.size >= 128) return;
    // A new subscriber missed earlier announcements. Reply once on the normal budget.
    for (const view of room.views.values()) view.dirty = true;
  }
  room.peers.set(key, peer);
  refresh(room);
};
const expireWatermarks = (project: Project, now: number) => {
  for (const [key, mark] of project.received) if (now - mark.seen > 31000) project.received.delete(key);
};
const expirePeers = (room: Room, now: number) => {
  const previous = room.peers.size;
  for (const [key, peer] of room.peers) if (now - peer.seen >= 15000) room.peers.delete(key);
  if (previous !== room.peers.size) refresh(room);
};
const closeProject = (project: Project) => {
  for (const room of project.rooms.values()) {
    room.peers.clear();
    retire(room);
    room.views.clear();
    void room.channel.then((channel) => channel.close()).catch(() => {});
  }
  project.rooms.clear();
};
export const createResourceLive = () => {
  const projects = new Map<string, Project>();
  const senders = new Map<
    string,
    { projectId: string; send: (message: ResourceLiveMessage) => Promise<ResourceLiveResult> }
  >();
  const { take, takeEvent } = createLiveBudget();
  const send = async (room: Room, viewId: string, message: ResourceLiveFrame["message"]) => {
    const sequence = ++room.sequence;
    const recipients = message.kind === "event" ? Array.from(room.peers.values(), (peer) => peer.viewId) : undefined;
    const channel = await room.channel;
    if (message.kind !== "leave" && !room.views.has(viewId)) return false;
    return channel.send({ version: 1, sequence, recipients, viewId, message, at: Date.now() }).catch(() => false);
  };
  const publishEvent = async (
    room: Room,
    view: View,
    message: Extract<ResourceLiveMessage, { kind: "event" }>,
  ): Promise<ResourceLiveResult> => {
    if (!takeEvent()) return "limited";
    const local = shareEvent(room, view, message);
    if (!room.peers.size && local) return "sent";
    if (!take()) return local ? "sent" : "limited";
    return (await send(room, view.viewId, message)) || local ? "sent" : "unavailable";
  };
  // An announcement burst can use the last slot just before a drag ends or a tab closes.
  // Keep the channel open for the departure, but never send it after the project unbinds.
  const departures = new Set<{ project: Project; release: (send: boolean) => void }>();
  const leave = (project: Project, room: Room, view: View) => {
    const deliver = () => send(room, view.viewId, { kind: "leave" });
    if (take()) return deliver();
    if (!view.sent || departures.size >= 64) return;
    return new Promise<boolean>((resolve, reject) => {
      departures.add({ project, release: (allowed) => (allowed ? deliver().then(resolve, reject) : resolve(false)) });
    });
  };
  const flushDepartures = () => {
    for (const departure of departures) {
      if (!take()) break;
      departures.delete(departure);
      departure.release(true);
    }
  };
  const tick = () => {
    flushDepartures();
    const now = Date.now();
    const due: Array<{ room: Room; view: View }> = [];
    for (const project of projects.values()) {
      expireWatermarks(project, now);
      for (const room of project.rooms.values()) {
        expirePeers(room, now);
        for (const view of room.views.values()) if (view.dirty || now - view.sent >= 5000) due.push({ room, view });
      }
    }
    for (const { room, view } of due.sort((a, b) => a.view.sent - b.view.sent)) {
      if (!take()) break;
      view.sent = now;
      view.dirty = false;
      void send(room, view.viewId, { kind: "state", value: view.state })
        .catch(() => false)
        .then((ok) => {
          if (!ok) view.dirty = true;
        });
    }
  };
  const timer = setInterval(tick, 100);
  timer.unref();
  const remove = (projectId: string, project: Project) => {
    if (projects.get(projectId) !== project) return;
    projects.delete(projectId);
    for (const departure of departures) {
      if (departure.project !== project) continue;
      departures.delete(departure);
      departure.release(false);
    }
    for (const [id, sender] of senders) if (sender.projectId === projectId) senders.delete(id);
    closeProject(project);
  };
  return {
    bind(projectId: string, connect: Connect) {
      const previous = projects.get(projectId);
      if (previous) remove(projectId, previous);
      const project: Project = { connect, rooms: new Map(), received: new Map() };
      projects.set(projectId, project);
      return () => remove(projectId, project);
    },
    async open(input: {
      projectId: string;
      resource: string;
      participant: ResourceParticipant;
      definition: ResourceLiveDefinition;
      receive: (update: ResourceLiveUpdate) => void;
    }) {
      const { projectId, resource, participant, definition, receive } = input;
      const project = projects.get(projectId);
      if (!project) throw new Error("Live connection unavailable");
      let current = project.rooms.get(resource);
      if (current && !isDeepStrictEqual(current.definition, definition)) {
        // An upgraded owner can open a new frame before the previous runtime's next renewal.
        retire(current);
        for (const view of current.views.values()) view.close();
        current = undefined;
      }
      if (senders.size >= 64) throw new Error("Live connection unavailable");
      if (!current) {
        const admitted = Promise.withResolvers<void>();
        const room: Room = {
          admitted,
          sequence: 0,
          leaves: new Set(),
          resource,
          received: project.received,
          views: new Map(),
          peers: new Map(),
          definition,
          channel: project.connect(
            resource,
            (...args) => accept(room, ...args),
            () => {
              admitted.resolve();
            },
          ),
        };
        current = room;
        project.rooms.set(resource, room);
      }
      const room = current;
      const { viewId } = openParticipantView(participant);
      const token = crypto.randomUUID();
      const close = () => {
        senders.delete(token);
        if (!room.views.delete(viewId)) return;
        const leaving = leave(project, room, view);
        if (leaving) {
          room.leaves.add(leaving);
          const done = () => room.leaves.delete(leaving);
          void leaving.then(done, done);
        }
        if (room.views.size) {
          if (view.shared !== undefined) refresh(room);
          return;
        }
        clearTimeout(room.localFlush);
        project.rooms.delete(resource);
        // Concurrent leaves can finish out of order. Closing the channel drops any still being sealed.
        void Promise.allSettled(room.leaves)
          .then(() => room.channel)
          .then((channel) => channel.close())
          .catch(() => {});
      };
      const view: View = { participant, viewId, receive, state: null, sent: 0, dirty: true, close };
      room.views.set(viewId, view);
      const publish = async (message: ResourceLiveMessage): Promise<ResourceLiveResult> => {
        if (!room.views.has(viewId) || !(await room.channel).available() || !room.views.has(viewId))
          return "unavailable";
        const parsed = resourceLiveMessageSchema.safeParse(message);
        if (!parsed.success || !validResourceMessage(definition, parsed.data)) return "invalid";
        if (parsed.data.kind === "state") {
          updateState(room, view, parsed.data.value);
          return "sent";
        }
        return publishEvent(room, view, parsed.data);
      };
      senders.set(token, { projectId, send: publish });
      try {
        if ((await room.channel).available()) room.admitted.resolve();
        if (!room.views.has(viewId)) throw new Error("Live connection closed");
        void room.admitted.promise.then(() => {
          if (!room.views.has(viewId)) return;
          view.shared = view.state;
          if (room.views.size > 1 || room.peers.size) refresh(room);
        });
        return { token, viewId, close, send: publish, ready: room.admitted.promise };
      } catch (error) {
        close();
        throw error;
      }
    },
    async publish(projectId: string, token: string, message: ResourceLiveMessage) {
      const sender = senders.get(token);
      if (!sender || sender.projectId !== projectId) return "unavailable" as const;
      return sender.send(message);
    },
    close() {
      clearInterval(timer);
      for (const [id, project] of projects) remove(id, project);
    },
  };
};
