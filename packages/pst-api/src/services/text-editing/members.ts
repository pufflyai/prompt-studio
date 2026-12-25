import { NativeDocumentRoomError, nativePresenceLimits } from "pst-api-contracts";
import type { TextEditingRequest, TextWireSnapshot } from "pst-api-contracts/extension-kernel";
import { validateTextEditorFrame } from "pst-sync/text";
import { validateTextGrant } from "./admission";
import { textFailure } from "./errors";
import { emitTextEvent } from "./events";
import { textHandleMember } from "./handles";
import { currentTextMembers } from "./member-ownership";
import type { TextConnection, TextEditingDeps, TextMember } from "./types";
export const roomAddress = (connection: TextConnection, member: TextMember) => {
  if (!member.room) throw textFailure("session_closed", "The text session is not open");
  return { projectId: connection.projectId, roomId: member.room.roomId, documentKey: member.room.documentKey };
};
export const textMember = (connection: TextConnection, handle: string) => {
  const id = textHandleMember(connection, handle);
  const member = connection.members.get(id);
  if (!member || member.handle !== handle || !member.grant)
    throw textFailure("session_closed", "The text session is closed");
  return member;
};
export const runTextMember = <T>(member: TextMember, run: () => Promise<T>) => {
  const work = member.queue.then(run);
  member.queue = work.catch(() => {});
  return work;
};
export const wireTextSnapshot = (
  member: TextMember,
  snapshot: Awaited<ReturnType<TextEditingDeps["documents"]["snapshot"]>>,
  editable = true,
): TextWireSnapshot => ({
  ...(snapshot.recordEditor && { recordEditor: snapshot.recordEditor }),
  state: Buffer.from(snapshot.state).toString("base64"),
  seedId: snapshot.seedId,
  sourceSeedId: snapshot.sourceSeedId,
  generation: snapshot.generation,
  sourceState: snapshot.sourceState ? Buffer.from(snapshot.sourceState).toString("base64") : undefined,
  revision: snapshot.revision,
  editable: editable && member.grant!.editable && member.room?.content.editable !== false,
});
export const submitTextMember = (
  deps: TextEditingDeps,
  connection: TextConnection,
  member: TextMember,
  request: Extract<TextEditingRequest, { operation: "submit" }>,
) =>
  runTextMember(member, async () => {
    const loaded = await validateTextGrant(deps, connection, member.grant!);
    if (member.ready) throw textFailure("session_closed", "This member has completed close preparation");
    if (request.sequence === member.sequence && request.update === member.lastFrame && member.lastAck)
      return { ...member.lastAck, editable: member.grant!.editable && loaded.content.editable !== false };
    if (!member.grant!.editable || loaded.content.editable === false)
      throw textFailure("source_read_only", "The text source is read only");
    if (request.sequence !== member.sequence + 1)
      throw textFailure("invalid_frame", "Text submissions must keep their member sequence");
    // Records verifies the writer and causal dependencies against its own durable graph.
    if (!deps.documents.recordFields) {
      const history = await deps.documents.snapshot(roomAddress(connection, member));
      await validateTextEditorFrame(history.sourceState ?? history.state, Buffer.from(request.update, "base64"));
    }
    const snapshot = await deps.documents.submit({
      acknowledgement: "durable",
      ...roomAddress(connection, member),
      update: Buffer.from(request.update, "base64"),
    });
    member.sequence = request.sequence;
    member.lastFrame = request.update;
    member.lastAck = wireTextSnapshot(member, snapshot);
    return member.lastAck;
  });

export const releaseTextMember = (deps: TextEditingDeps, connection: TextConnection, member: TextMember) => {
  const pending = connection.releasing.get(member);
  if (pending) return pending;
  if (connection.members.get(member.id) === member) connection.members.delete(member.id);
  member.stop?.();
  // Detach immediately so a pending open cannot claim a successor, but keep its cleanup retryable.
  const work = Promise.resolve().then(async () => {
    try {
      await member.queue;
      if (member.room) {
        try {
          await deps.documents.release(roomAddress(connection, member));
        } catch (error) {
          // Project withdrawal may already have closed this previously opened room.
          if (!(error instanceof NativeDocumentRoomError && error.code === "not_found")) throw error;
        }
      }
      connection.releasing.delete(member);
      if (
        member.grant &&
        connection.selected !== member.grant.token &&
        !currentTextMembers(connection).some((value) => value.grant === member.grant)
      )
        connection.grants.delete(member.grant.token);
      connection.barrier?.waiting.delete(member);
      if (connection.barrier && !connection.barrier.waiting.size) connection.barrier.resolve();
    } catch (error) {
      connection.releasing.set(member, undefined);
      throw error;
    }
  });
  connection.releasing.set(member, work);
  return work;
};

export const registerTextMember = (connection: TextConnection, memberId: string) => {
  if (connection.members.has(memberId)) return;
  if (connection.barrier && !connection.barrier.waiting.size)
    throw textFailure("session_closed", "This placement has completed close preparation");
  if (connection.members.size >= nativePresenceLimits.rooms)
    throw textFailure("capability_denied", "This placement has reached its text member limit");
  const member: TextMember = {
    id: memberId,
    handle: "",
    queue: Promise.resolve(),
    sequence: 0,
    version: 0,
    selection: null,
  };
  connection.members.set(memberId, member);
  connection.barrier?.waiting.add(member);
  if (connection.barrier) emitTextEvent(connection, { type: "prepareClose", barrierId: connection.barrier.id });
};
