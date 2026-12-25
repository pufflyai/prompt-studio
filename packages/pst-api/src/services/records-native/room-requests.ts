import { NativeDocumentRoomError } from "pst-api-contracts";
import { StorageRevisionChangedError } from "pst-sync";
import { apiLogger } from "../../lib/logger";
import type { Room, RoomRequest } from "../native-documents/room-snapshot";
import { RetryWorkspaceProjection } from "./file-field";
import type { openRecordEditor } from "./record-editor";

export interface FieldRoom extends Room {
  editor: Awaited<ReturnType<typeof openRecordEditor>>;
  controller: AbortController;
  stop: () => void;
  key: string;
  projectionKey?: string;
  workspaceFile: boolean;
}

type ProjectCopy = (signal: AbortSignal) => Promise<unknown>;
interface Dependencies {
  rooms: Map<string, FieldRoom>;
  track<T>(projectId: string, action: (signal: AbortSignal) => Promise<T>): Promise<T>;
  verifyRoom(
    room: FieldRoom,
    projectId: string,
    signal: AbortSignal,
    write: boolean,
    workspaceBinding?: string,
  ): Promise<ProjectCopy | undefined>;
}

export const createFieldRoomRequests = ({ rooms, track, verifyRoom }: Dependencies) => {
  const projecting = new Set<string>();
  const fileQueues = new Map<string, Promise<unknown>>();
  const projectCopy = async (room: FieldRoom, signal: AbortSignal, project: ProjectCopy) => {
    const key = room.workspaceFile ? room.projectionKey : undefined;
    if (key) projecting.add(key);
    const active = AbortSignal.any([room.controller.signal, signal]);
    try {
      await project(active);
    } catch (error) {
      const staleArtifact = !room.workspaceFile && error instanceof StorageRevisionChangedError;
      if (!staleArtifact && !(error instanceof RetryWorkspaceProjection)) throw error;
      // A peer or outside edit is already durable. Recheck the room and
      // permissions, then retry only the projection with fresh observations.
      const refreshed = await verifyRoom(room, room.owner.workbenchId, active, true);
      if (!refreshed) throw error;
      await refreshed(active);
    } finally {
      if (key) projecting.delete(key);
    }
  };
  const run = <T>(
    request: RoomRequest,
    mode: "read" | "write" | "release",
    action: (room: FieldRoom) => Promise<T>,
    acknowledgeField = false,
  ) => {
    const ack = acknowledgeField ? Promise.withResolvers<T>() : undefined;
    let acknowledged = false;
    const completion = track(request.projectId, async (signal) => {
      const room = rooms.get(request.roomId);
      if (
        !room ||
        room.owner.workbenchId !== request.projectId ||
        (request.documentKey !== undefined && request.documentKey !== room.documentKey)
      )
        throw new NativeDocumentRoomError("not_found", "Editor room not found");
      // Two rooms can edit the same file. Keep its revision check, submission and
      // projection together so a peer cannot invalidate the checked file version.
      const key = room.projectionKey;
      if (mode === "read" && acknowledgeField && key && projecting.has(key)) {
        await verifyRoom(room, request.projectId, signal, false, room.documentKey);
        return action(room);
      }
      const previous = key ? (fileQueues.get(key) ?? room.queue) : room.queue;
      const result = previous.then(async () => {
        const projectFile =
          mode === "release" ? undefined : await verifyRoom(room, request.projectId, signal, mode === "write");
        const result = await action(room);
        if (!projectFile) return result;
        // Acknowledge the durable edit before invoking a workspace handler. The
        // tracked queue still owns the file work through flush, close and shutdown.
        if (ack && room.workspaceFile) {
          acknowledged = true;
          ack.resolve(result);
        }
        await projectCopy(room, signal, projectFile);
        return result;
      });
      const tail = result.catch(() => {});
      room.queue = tail;
      if (key) {
        fileQueues.set(key, tail);
        void tail.then(() => {
          if (fileQueues.get(key) === tail) fileQueues.delete(key);
        });
      }
      return result;
    });
    if (!ack) return completion;
    void completion.then(ack.resolve, (error) => {
      if (!acknowledged) ack.reject(error);
      else
        apiLogger.warn(
          { event: "native_document.projection.pending", error },
          "Shared text is saved. File projection is pending.",
        );
    });
    return ack.promise;
  };
  return run;
};
