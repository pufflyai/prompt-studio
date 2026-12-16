import type {
  ApprovalInput,
  CombineQueuedFollowUpsInput,
  DraftHarnessCommandInput,
  FollowUpInput,
  HarnessCommandState,
  HarnessOperation,
  PendingQueuedFollowUpsResponse,
  QueuedFollowUpUpdateResponse,
  QueuedSteeringResult,
  ResolveSessionIdInput,
  ResolveSessionIdResponse,
  SessionAttachment,
  SessionAttachmentDetails,
  SessionConversationResponse,
  SessionCreateRequest,
  SessionCreateResponse,
  SessionDetails,
  SessionFollowUpRequest,
  SessionFollowUpResponse,
  SessionQueuedMessagesResponse,
  SessionSteeringInput,
  SteerQueuedFollowUpInput,
  UpdateQueuedFollowUpInput,
} from "pstdio-api-contracts";
import type { Session } from "../resources";
import type { RequestFn } from "./request";
import { createSessionImportsClient } from "./session-imports";
import { createSessionQueryClient } from "./session-query";
import { retainSessionResources } from "./session-resource-retention";
import type { createSessionStreamTransport } from "./session-stream";
import type { SseEvent } from "./sse";

export type SessionClient = ReturnType<typeof createSessionQueryClient> & {
  imports: ReturnType<typeof createSessionImportsClient>;
  getDraftHarnessCommands(
    input: DraftHarnessCommandInput,
    signal?: AbortSignal,
  ): Promise<HarnessCommandState & { harnessId: string }>;
  get(sessionId: string): Promise<Session & SessionDetails>;
  getHarnessCommands(sessionId: string, signal?: AbortSignal): Promise<HarnessCommandState & { harnessId: string }>;
  invokeHarnessOperation(
    sessionId: string,
    operation: HarnessOperation,
    harnessId?: string,
  ): Promise<{ status: "completed" | "started"; message?: string }>;
  uploadAttachment(
    projectId: string,
    input: { name: string; data: Uint8Array | ArrayBuffer; mimeType?: string | null },
  ): Promise<SessionAttachment & SessionAttachmentDetails>;
  deleteAttachment(projectId: string, fileId: string): Promise<void>;
  create(projectId: string, input: Omit<SessionCreateRequest, "projectId">): Promise<SessionCreateResponse>;
  archive(sessionId: string): Promise<void>;
  fork(sessionId: string, options?: { messageId?: string }): Promise<SessionCreateResponse>;
  delete(sessionId: string): Promise<void>;
  followUp(sessionId: string, input: SessionFollowUpRequest | FollowUpInput): Promise<SessionFollowUpResponse>;
  steer(sessionId: string, input: SessionSteeringInput): Promise<QueuedSteeringResult>;
  approve(sessionId: string, input: ApprovalInput): Promise<void>;
  getConversation(sessionId: string, signal?: AbortSignal): Promise<SessionConversationResponse>;
  getQueuedMessages(sessionId: string, options?: { signal?: AbortSignal }): Promise<SessionQueuedMessagesResponse>;
  steerQueuedFollowUp(
    sessionId: string,
    queuePosition: number,
    input: SteerQueuedFollowUpInput,
  ): Promise<QueuedSteeringResult>;
  getQueuedFollowUps(sessionId: string): Promise<PendingQueuedFollowUpsResponse>;
  updateQueuedFollowUp(
    sessionId: string,
    queuePosition: number,
    input: UpdateQueuedFollowUpInput,
  ): Promise<QueuedFollowUpUpdateResponse>;
  combineQueuedFollowUps(
    sessionId: string,
    queuePosition: number,
    input: CombineQueuedFollowUpsInput,
  ): Promise<QueuedFollowUpUpdateResponse>;
  removeQueuedFollowUp(sessionId: string, queuePosition: number, expectedRevision?: string): Promise<{ ok: true }>;
  moveQueuedFollowUp(
    sessionId: string,
    queuePosition: number,
    input: {
      direction: "up" | "down";
      expectedRevision?: string;
      steps?: number;
      expectedOrder?: { queuePosition: number; revision: string }[];
    },
  ): Promise<{ ok: true; queuePosition: number }>;
  resolveSessionId(input: ResolveSessionIdInput): Promise<ResolveSessionIdResponse>;
  updateStatus(sessionId: string, status: string): Promise<Session & SessionDetails>;
  rename(sessionId: string, title: string): Promise<Session & SessionDetails>;
  stream(sessionId: string, onEvent: (event: SseEvent) => void, options?: { signal?: AbortSignal }): Promise<void>;
  connectStream(sessionId: string, handlers: SessionStreamHandlers): SessionStreamConnection;
  /** Keep a session's idle tool resources while a tab or other consumer is open. Close to release interest. */
  retainResources(sessionId: string): SessionStreamConnection;
};

export type SessionStreamHandlers = {
  onReady?: (data: unknown) => void;
  onPatch?: (data: unknown) => void;
  onApprovalRequest?: (data: unknown) => void;
  onQueuedMessages?: (data: SessionQueuedMessagesResponse | { error: string }) => void;
  onEnd?: (data: unknown) => void;
  onError?: (error: unknown) => void;
};

export type SessionStreamConnection = {
  close: () => void;
};

const dispatchSessionStreamEvent = (event: string, data: unknown, handlers: SessionStreamHandlers) => {
  if (event === "ready") {
    handlers.onReady?.(data);
    return;
  }

  if (event === "patch") {
    handlers.onPatch?.(data);
    return;
  }

  if (event === "approval_request") {
    handlers.onApprovalRequest?.(data);
    return;
  }

  if (event === "queued_messages") {
    handlers.onQueuedMessages?.(data as SessionQueuedMessagesResponse | { error: string });
    return;
  }

  if (event === "end") {
    handlers.onEnd?.(data);
  }
};

export const createSessionClient = (
  request: RequestFn,
  streams: ReturnType<typeof createSessionStreamTransport>,
): SessionClient => {
  return {
    ...createSessionQueryClient(request),
    imports: createSessionImportsClient(request),
    retainResources: (sessionId) => retainSessionResources(streams, sessionId),
    getDraftHarnessCommands: (input, signal) =>
      request("/v1/sessions/harness-command-state", { method: "POST", body: input, signal }),
    getHarnessCommands: (sessionId, signal) => request(`/v1/sessions/${sessionId}/harness-commands`, { signal }),
    invokeHarnessOperation: (sessionId, operation, harnessId) =>
      request(`/v1/sessions/${sessionId}/harness-commands`, { method: "POST", body: { operation, harnessId } }),
    get: (sessionId) => request(`/v1/sessions/${sessionId}`),
    uploadAttachment: (projectId, input) =>
      request(`/v1/projects/${encodeURIComponent(projectId)}/session-attachments`, {
        method: "POST",
        body: input.data,
        headers: {
          "content-type": input.mimeType || "application/octet-stream",
          "x-file-name": encodeURIComponent(input.name),
        },
      }),
    deleteAttachment: (projectId, fileId) =>
      request(`/v1/projects/${encodeURIComponent(projectId)}/session-attachments/${encodeURIComponent(fileId)}`, {
        method: "DELETE",
      }),
    create: (projectId, input) => request("/v1/sessions", { method: "POST", body: { ...input, projectId } }),
    archive: (sessionId) => request(`/v1/sessions/${sessionId}/archive`, { method: "POST" }),
    fork: (sessionId, options) => {
      const query = options?.messageId === undefined ? "" : `?${new URLSearchParams({ messageId: options.messageId })}`;
      return request(`/v1/sessions/${sessionId}/fork${query}`, { method: "POST" });
    },
    delete: (sessionId) => request(`/v1/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),
    followUp: (sessionId, input) => request(`/v1/sessions/${sessionId}/follow-up`, { method: "POST", body: input }),
    steer: (sessionId, input) => request(`/v1/sessions/${sessionId}/steer`, { method: "POST", body: input }),
    approve: (sessionId, input) => request(`/v1/sessions/${sessionId}/approve`, { method: "POST", body: input }),
    getConversation: (sessionId, signal) => request(`/v1/sessions/${sessionId}/conversation`, { signal }),
    getQueuedMessages: (sessionId, options) => request(`/v1/sessions/${sessionId}/queued-messages`, options),
    steerQueuedFollowUp: (sessionId, queuePosition, input) =>
      request(`/v1/sessions/${sessionId}/queued-follow-ups/${queuePosition}/steer`, { method: "POST", body: input }),
    getQueuedFollowUps: (sessionId) => request(`/v1/sessions/${sessionId}/queued-follow-ups`),
    updateQueuedFollowUp: (sessionId, queuePosition, input) =>
      request(`/v1/sessions/${sessionId}/queued-follow-ups/${queuePosition}`, { method: "PATCH", body: input }),
    combineQueuedFollowUps: (sessionId, queuePosition, input) =>
      request(`/v1/sessions/${sessionId}/queued-follow-ups/${queuePosition}/combine`, { method: "POST", body: input }),
    removeQueuedFollowUp: (id, position, expectedRevision = "") =>
      request(
        `/v1/sessions/${encodeURIComponent(id)}/queued-follow-ups/${position}?expectedRevision=${encodeURIComponent(expectedRevision)}`,
        { method: "DELETE" },
      ),
    moveQueuedFollowUp: (id, position, body) =>
      request(`/v1/sessions/${encodeURIComponent(id)}/queued-follow-ups/${position}/move`, { method: "POST", body }),
    resolveSessionId: (input) => request("/v1/sessions/resolve-session-id", { method: "POST", body: input }),
    updateStatus: (sessionId, status) =>
      request(`/v1/sessions/${sessionId}/status`, { method: "PATCH", body: { status } }),
    rename: (sessionId, title) => request(`/v1/sessions/${sessionId}/title`, { method: "PATCH", body: { title } }),
    stream: (sessionId, onEvent, options = {}) =>
      new Promise<void>((resolve, reject) => {
        const subscription = streams.subscribe(sessionId, {
          onEvent: (event, data) => {
            onEvent({
              event,
              data: JSON.stringify(data),
            });
            if (event === "end") resolve();
          },
          onError: reject,
        });
        options.signal?.addEventListener(
          "abort",
          () => {
            subscription.close();
            resolve();
          },
          { once: true },
        );
      }),
    connectStream: (sessionId, handlers) =>
      streams.subscribe(sessionId, {
        onEvent: (event, data) => dispatchSessionStreamEvent(event, data, handlers),
        onError: (error) => handlers.onError?.(error),
      }),
  };
};
