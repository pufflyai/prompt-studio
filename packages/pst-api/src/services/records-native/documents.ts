import { NativeDocumentRoomError } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { createNativeDocumentService } from "../native-documents/documents";
import type { Room, RoomRequest } from "../native-documents/room-snapshot";
import type { NativeRoomOpenInput } from "../native-documents/room-source";
import { createNativeSessionPresence } from "../native-documents/session-presence";
import type { resolveNativeTextAccess } from "../native-documents/source-access";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { nativeAdmissionTarget, validateNativeSourceAuthority } from "../native-documents/validate-writable-source";
import type { createProjectWork } from "../project-work";
import { recordId } from "../records/identity";
import type { RecordsService } from "../records/types";
import type { createNativeFieldSessions } from "./field-sessions";
import { openRecordEditor } from "./record-editor";

type Documents = ReturnType<typeof createNativeDocumentService> & { recordFields: true };
type Dependencies = Pick<Parameters<typeof createNativeDocumentService>[0], "deviceId" | "presenceIdentity"> & {
  catalog: NonNullable<Parameters<typeof createNativeDocumentService>[0]["catalog"]>;
  projectWork: ReturnType<typeof createProjectWork>;
  fields: ReturnType<typeof createNativeFieldSessions>;
  records: RecordsService;
  access: (input: Parameters<typeof resolveNativeTextAccess>[1]) => ReturnType<typeof resolveNativeTextAccess>;
};
interface FieldRoom extends Room {
  editor: Awaited<ReturnType<typeof openRecordEditor>>;
  controller: AbortController;
  stop: () => void;
  key: string;
  projectionKey?: string;
}

const readOnly = () => new NativeDocumentSourceError(403, "source_read_only", "The text source is read only");
const requireField = (loaded: Awaited<ReturnType<typeof resolveNativeTextAccess>>) => {
  if (
    !(
      "verifiedRecordField" in loaded &&
      loaded.verifiedRecordField &&
      "field" in loaded &&
      loaded.field &&
      loaded.backingRecordId &&
      loaded.generation
    )
  )
    throw new NativeDocumentSourceError(
      409,
      "native_document_source_unavailable",
      "This source requires a file projection",
    );
  const ownerId = canonicalExtensionId(loaded.owner.extensionId);
  return {
    owner: { projectId: loaded.owner.workbenchId, ownerId },
    id: loaded.backingRecordId,
    path: loaded.field,
  };
};

const validateRecovery = (input: NativeRoomOpenInput, editable: boolean, generation?: string) => {
  if (!editable && (input.pendingUpdate || input.sourceState)) throw readOnly();
  if (
    (input.recordDraft && !input.pendingUpdate) ||
    (input.pendingUpdate && !input.sourceState) ||
    (input.sourceState && !input.recordResume) ||
    ((input.recordResume !== undefined || input.generation !== undefined) && input.generation !== generation)
  )
    throw new NativeDocumentRoomError("missing_history", "The original editor proof and lifetime are required");
};

export const createRecordsNativeDocuments = (deps: Dependencies) => {
  const { projectWork, fields } = deps;
  const rooms = new Map<string, FieldRoom>();
  const fileQueues = new Map<string, Promise<unknown>>();
  const presence = createNativeSessionPresence({ deviceId: deps.deviceId, identity: deps.presenceIdentity });
  const lifetime = new AbortController();
  const work = new Set<Promise<unknown>>();
  const track = <T>(projectId: string, action: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal) => {
    const upstream = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    const result = projectWork.run(projectId, action, upstream, { cancelOnFreeze: true });
    work.add(result);
    return result.finally(() => work.delete(result));
  };
  const release = (id: string, room: FieldRoom) => {
    if (!rooms.delete(id)) return;
    room.controller.abort();
    room.stop();
    presence.closeRoom(id);
    room.editor.release();
    for (const close of room.closeWatchers) close();
  };
  const resolveSource = async (input: Parameters<Documents["resolveSource"]>[0]) => {
    const loaded = await deps.access({ ...input, verifyRecordField: true });
    requireField(loaded);
    if ("fileProjection" in loaded && loaded.fileProjection)
      loaded.content = { ...loaded.content, content: loaded.fileProjection.content };
    return loaded;
  };
  const open = async (input: NativeRoomOpenInput, signal: AbortSignal) => {
    const { projectId } = input;
    const controller = new AbortController();
    const stop = deps.catalog.subscribeInvalidation((event) => {
      if (event.projectId && event.projectId !== projectId) return;
      if (event.reason === "webviews_built" || event.reason === "runtime_refresh") return;
      controller.abort(new NativeDocumentSourceError(409, "source_retired", "The source provider changed"));
    });
    let opening = true;
    const admission = {
      signal: controller.signal,
      assertCurrent() {
        if (opening) signal.throwIfAborted();
        lifetime.signal.throwIfAborted();
        controller.signal.throwIfAborted();
        projectWork.assertAvailable(projectId);
      },
    };
    let editor: FieldRoom["editor"] | undefined;
    try {
      const loaded = await resolveSource({ ...nativeAdmissionTarget(input), projectId, signal });
      if (input.expectedSource) validateNativeSourceAuthority(loaded, input.expectedSource);
      input.validateLoaded?.(loaded);
      const editable = loaded.content.editable !== false && input.access !== "read";
      validateRecovery(input, editable, loaded.generation);
      const field = requireField(loaded);
      editor = await openRecordEditor(fields, {
        ...field,
        admission,
        resume: input.recordResume,
        draft:
          input.recordDraft && input.sourceState
            ? { ...input.recordDraft, originalState: Buffer.from(input.sourceState).toString("base64") }
            : undefined,
      });
      // Browser history is never imported. The signed lineage and the engine's stored graph prove each dependency.
      const snapshot = input.pendingUpdate ? await editor.submit(input.pendingUpdate) : await editor.snapshot();
      admission.assertCurrent();
      const projectFile = "fileProjection" in loaded ? loaded.fileProjection?.project : undefined;
      if (editable && projectFile) await projectFile(controller.signal, Boolean(input.pendingUpdate));
      admission.assertCurrent();
      const { owner, documentKey, generation } = loaded;
      const roomId = crypto.randomUUID();
      rooms.set(roomId, {
        editor,
        controller,
        stop,
        owner,
        documentKey,
        generation,
        editable,
        target: nativeAdmissionTarget(input),
        key: recordId(field.owner.ownerId, field.id),
        projectionKey: projectFile ? JSON.stringify([projectId, field.owner.ownerId, field.id]) : undefined,
        queue: Promise.resolve(),
        closeWatchers: new Set(),
      });
      opening = false;
      return { ...snapshot, roomId, owner, documentKey, content: { ...loaded.content, editable } };
    } catch (error) {
      controller.abort();
      stop();
      editor?.release();
      throw error;
    }
  };
  const verifyRoom = async (room: FieldRoom, projectId: string, signal: AbortSignal, write: boolean) => {
    room.controller.signal.throwIfAborted();
    const source = await resolveSource({ ...room.target, projectId, signal });
    validateNativeSourceAuthority(source, room);
    if (write && (!room.editable || source.content.editable === false)) throw readOnly();
    signal.throwIfAborted();
    room.controller.signal.throwIfAborted();
    // Project with this invocation's observations, including the latest disk revision.
    return "fileProjection" in source ? source.fileProjection?.project : undefined;
  };
  const run = <T>(request: RoomRequest, mode: "read" | "write" | "release", action: (room: FieldRoom) => Promise<T>) =>
    track(request.projectId, async (signal) => {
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
      const previous = key ? (fileQueues.get(key) ?? room.queue) : room.queue;
      const result = previous.then(async () => {
        const projectFile =
          mode === "release" ? undefined : await verifyRoom(room, request.projectId, signal, mode === "write");
        const result = await action(room);
        if (mode === "write" && projectFile) await projectFile(AbortSignal.any([room.controller.signal, signal]));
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
  const close: Documents["close"] = (request) => run(request, "release", async (room) => release(request.roomId, room));
  return {
    recordFields: true,
    // Records subscriptions already carry the field. There are no additional relay documents.
    sources: { current: () => [], watch: () => () => {} },
    live: presence.live,
    typing: presence.typing,
    presence: {
      join: (request) => run(request, "read", (room) => presence.join(room, request)),
      update: (request) => run(request, "read", async () => presence.update(request)),
    },
    resolveSource: (input) => track(input.projectId, (signal) => resolveSource({ ...input, signal }), input.signal),
    open: (input) => track(input.projectId, (signal) => open(input, signal), input.signal),
    snapshot: (request) => run(request, "read", (room) => room.editor.snapshot()),
    submit: (request) => run(request, "write", (room) => room.editor.submit(request.update)),
    project: (request) =>
      run(request, "write", async (room) => {
        const current = await room.editor.snapshot();
        if (request.revision > current.revision)
          throw new NativeDocumentRoomError("invalid_frame", "Projection exceeds the durable revision");
        return { revision: request.revision };
      }),
    flush: (request) =>
      run(request, "write", async (room) => {
        await room.editor.snapshot();
      }),
    watch: (request, changed, onClose) =>
      run(request, "read", async (room) => {
        const stop = deps.records.subscribeSpaceChanges(request.projectId, (event, ids) => {
          if (event.space.type === "project" && (event.origin === "reset" || ids.includes(room.key))) changed();
        });
        const unsubscribe = () => {
          stop();
          room.closeWatchers.delete(end);
        };
        const end = () => {
          unsubscribe();
          onClose?.();
        };
        room.closeWatchers.add(end);
        return unsubscribe;
      }),
    release: close,
    close,
    async withdrawProject(projectId) {
      for (const [id, room] of rooms) if (room.owner.workbenchId === projectId) release(id, room);
    },
    async recover() {
      lifetime.signal.throwIfAborted();
      if (rooms.size) throw new Error("Editor recovery must precede open rooms");
    },
    async dispose() {
      lifetime.abort();
      await Promise.allSettled([...work]);
      for (const [id, room] of rooms) release(id, room);
      presence.close();
    },
  } satisfies Documents;
};
