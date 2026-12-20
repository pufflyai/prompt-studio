import { type LiveClientMessage, type LiveProtocolVersion, liveClientMessageSchema } from "pst-sync-contracts";

export interface PeerLiveData {
  protocolVersion: LiveProtocolVersion;
  discovery: Set<string | null>;
  deviceId: string;
  projectId: string;
  accountId: string;
}
const topicKey = (accountId: string, projectId: string, spaceOwner: string | null, topic: string) =>
  JSON.stringify([accountId, projectId, spaceOwner, topic]);

/** Wire-level subscription peer for packaged sync tests; production routing has separate integration coverage. */
export const createPeerLive = () => {
  const sockets = new Set<Bun.ServerWebSocket<PeerLiveData>>();
  const topicMessage = (
    socket: Bun.ServerWebSocket<PeerLiveData>,
    message: Extract<LiveClientMessage, { topic: string }>,
  ) => {
    const key = topicKey(socket.data.accountId, socket.data.projectId, message.spaceOwner, message.topic);
    if (message.type === "subscribe") socket.subscribe(key);
    if (message.type === "unsubscribe") socket.unsubscribe(key);
    if (message.type === "publish")
      socket.publish(
        key,
        JSON.stringify({
          type: "event",
          spaceOwner: message.spaceOwner,
          topic: message.topic,
          deviceId: socket.data.deviceId,
          payload: message.payload,
        }),
      );
    if (message.type === "follow")
      socket.send(
        JSON.stringify({ type: "subscribers", spaceOwner: message.spaceOwner, topic: message.topic, active: false }),
      );
  };
  return {
    changed(
      notice: { spaceOwner: string | null; documentId: string; lastSequence: number; stateId: unknown },
      created: boolean,
      scope: Pick<PeerLiveData, "accountId" | "projectId">,
    ) {
      for (const socket of sockets) {
        if (socket.data.accountId !== scope.accountId || socket.data.projectId !== scope.projectId) continue;
        const key = topicKey(socket.data.accountId, socket.data.projectId, notice.spaceOwner, notice.documentId);
        if (socket.isSubscribed(key)) socket.send(JSON.stringify({ type: "changed", ...notice }));
        else if (created && socket.data.discovery.has(notice.spaceOwner))
          socket.send(JSON.stringify({ type: "discovered", ...notice }));
      }
    },
    handlers: {
      open(socket: Bun.ServerWebSocket<PeerLiveData>) {
        sockets.add(socket);
        socket.send(JSON.stringify({ type: "ready", protocolVersion: socket.data.protocolVersion }));
      },
      message(socket: Bun.ServerWebSocket<PeerLiveData>, data: string | Buffer) {
        const message = liveClientMessageSchema.parse(JSON.parse(String(data)));
        if ("spaceOwner" in message && message.spaceOwner !== null && message.spaceOwner !== socket.data.accountId)
          return socket.close(1008);
        if (message.type === "discover") socket.data.discovery.add(message.spaceOwner);
        if (message.type === "undiscover") socket.data.discovery.delete(message.spaceOwner);
        if ("topic" in message) topicMessage(socket, message);
        if ("requestId" in message && message.requestId)
          socket.send(JSON.stringify({ type: "control-result", requestId: message.requestId, retryAfterMs: 0 }));
      },
      close(socket: Bun.ServerWebSocket<PeerLiveData>) {
        sockets.delete(socket);
      },
    },
  };
};
