import type {
  HarnessAttachment,
  HarnessParams,
  SessionAttachmentRef,
  SessionMessageSender,
} from "pstdio-api-contracts";
import type { ResourceRef } from "pstdio-db";
import type { SessionsRouteDeps } from "./deps";
import type { ExistingSession } from "./session-scheduler-internals";
export type CreateSessionInput = {
  sessionId?: string;
  submission?: Parameters<SessionsRouteDeps["sessionService"]["createQueuedWithEntry"]>[0]["submission"];
  sender?: SessionMessageSender;
  projectId: string;
  workspaceId?: string;
  title: string;
  agentId: string;
  prompt: string;
  attachments?: HarnessAttachment[];
  attachmentRefs?: SessionAttachmentRef[];
  model?: string;
  params?: HarnessParams;
  originalSessionId?: string;
  cwd?: string;
  anchors?: ResourceRef[];
  onCreated?: (session: ExistingSession) => Promise<void>;
  signal?: AbortSignal;
};

export type StartOrQueueResult = { status: "dispatched" } | { status: "queued"; queue_position: number };
