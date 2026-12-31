import type { SessionMessageInfo, SessionMessagesResponse } from "@opencode/client";
import type { HarnessAttachment, HarnessParams } from "@pstdio/sdk/extensions";
import { createOpencodeAuthentication } from "./authentication";
import { afterOpencodePlugins } from "./opencode-catalog-readiness";
import { createCommandApi } from "./opencode-commands";
import { createSessionDiscovery } from "./opencode-discovery";
import { buildHeaders, buildRequestUrl, type OpencodeFetcher, requestJson, requireResponseOk } from "./opencode-http";
import { toOpencodeModel } from "./opencode-model";
import { promptBody } from "./opencode-prompt";
import { createQuestionApi } from "./opencode-questions";
import {
  canConnectToHost,
  createServerConnection,
  defaultPingServer,
  defaultStartServer,
  type OpencodeServerStarter,
  type OpencodeServerStore,
} from "./opencode-server";
import { waitForOpencodeIdle } from "./opencode-session-wait";
import { toSessionSnapshot } from "./opencode-snapshot";
import { createSteeringApi } from "./opencode-steering";
import { createRequestEnvironment } from "./request-environment";

type OpencodeServiceDeps = {
  reuseExisting?: boolean;
  startServer: OpencodeServerStarter;
  serverStore: OpencodeServerStore;
  pingServer: (url: string) => Promise<boolean>;
  isPortOpen: (options: { host: string; port: number }) => Promise<boolean>;
  fetcher: OpencodeFetcher;
};

type OpencodeSessionStartInput = {
  prepare?: (id: string) => Promise<void>;
  signal?: AbortSignal;
  prompt: string;
  harnessRequestId?: string;
  attachments?: HarnessAttachment[];
  model?: string | null;
  params?: HarnessParams;
  cwd?: string;
};

type OpencodeSessionStartResult = {
  sessionId: string;
  messageAccepted: Promise<void>;
  messageComplete: Promise<void>;
};

type OpencodeSessionMessageInput = {
  signal?: AbortSignal;
  sessionId: string;
  prompt: string;
  harnessRequestId?: string;
  attachments?: HarnessAttachment[];
  model?: string | null;
  params?: HarnessParams;
  cwd?: string;
};

const resolveMockSessionId = () => {
  const fixed = process.env.OPENCODE_MOCK_SESSION_ID?.trim();
  if (fixed) return fixed;

  const prefix = process.env.OPENCODE_MOCK_SESSION_ID_PREFIX?.trim();
  if (prefix) return `${prefix}${crypto.randomUUID()}`;

  return null;
};

const serviceDependencies = (overrides: Partial<OpencodeServiceDeps>) => ({
  reuseExisting: overrides.reuseExisting,
  startServer: overrides.startServer ?? defaultStartServer,
  serverStore: overrides.serverStore ?? { read: async () => null, write: async () => {}, clear: async () => {} },
  pingServer: overrides.pingServer ?? defaultPingServer,
  isPortOpen: overrides.isPortOpen ?? canConnectToHost,
  fetcher: overrides.fetcher ?? fetch,
});

export const createOpencodeService = (overrides: Partial<OpencodeServiceDeps> = {}) => {
  const deps = serviceDependencies(overrides);
  const { withServerUrl, dispose, cancelPendingStartup } = createServerConnection(deps);

  const { withRequest, checkServer } = createRequestEnvironment(deps.fetcher, withServerUrl);

  const getModelCatalog = (signal?: AbortSignal) =>
    withServerUrl(
      (baseUrl) => {
        const directory = process.cwd();
        return afterOpencodePlugins({ fetcher: deps.fetcher, baseUrl, directory, signal }, async (readySignal) => {
          const { response, text } = await requestJson(
            deps.fetcher,
            buildRequestUrl(baseUrl, "/api/model", directory),
            {
              method: "GET",
              headers: buildHeaders(directory),
              signal: readySignal,
            },
          );
          requireResponseOk(response, "", "OpenCode model discovery failed");
          return text;
        });
      },
      { retry: true },
    );

  const postSessionMessage = async (
    baseUrl: string,
    sessionId: string,
    directory: string,
    prompt: string,
    attachments?: HarnessAttachment[],
    model?: string | null,
    params?: HarnessParams,
    signal?: AbortSignal,
    harnessRequestId?: string,
  ) => {
    const headers = buildHeaders(directory);
    checkServer(sessionId, baseUrl);
    const selectedModel = toOpencodeModel(model, params);
    if (selectedModel) {
      const selection = await requestJson(
        deps.fetcher,
        buildRequestUrl(baseUrl, `/api/session/${sessionId}/model`, directory),
        {
          method: "POST",
          headers,
          signal,
          body: { model: selectedModel },
        },
      );
      requireResponseOk(selection.response, selection.text, "OpenCode model selection failed");
    }
    const messageUrl = buildRequestUrl(baseUrl, `/api/session/${sessionId}/prompt`, directory);
    const messageResponse = await requestJson<{ data?: { id?: string } }>(deps.fetcher, messageUrl, {
      method: "POST",
      headers,
      signal,
      body: await promptBody(prompt, attachments, harnessRequestId),
    });
    requireResponseOk(messageResponse.response, messageResponse.text, "OpenCode session.prompt failed");
    if (!messageResponse.parsed?.data?.id) throw new Error("OpenCode did not accept the prompt.");
  };

  const waitForIdle = (sessionId: string, directory: string, signal?: AbortSignal) =>
    waitForOpencodeIdle({ fetcher: deps.fetcher, withServerUrl, sessionId, directory, signal });

  const startSession = async (input: OpencodeSessionStartInput): Promise<OpencodeSessionStartResult> => {
    const mockSessionId = resolveMockSessionId();

    if (mockSessionId) {
      return { sessionId: mockSessionId, messageAccepted: Promise.resolve(), messageComplete: Promise.resolve() };
    }

    const prompt = input.prompt.trim() || "New session";
    const directory = input.cwd?.trim() || process.cwd();

    const createAndPrompt = async (baseUrl: string) => {
      const headers = buildHeaders(directory);
      const createUrl = buildRequestUrl(baseUrl, "/api/session", directory);

      const createResponse = await requestJson<{ data?: { id?: string } }>(deps.fetcher, createUrl, {
        method: "POST",
        headers,
        body: { location: { directory }, model: toOpencodeModel(input.model, input.params) },
      });

      requireResponseOk(createResponse.response, createResponse.text, "OpenCode session.create failed");

      const sessionId = createResponse.parsed?.data?.id;
      if (!sessionId) throw new Error("Opencode session id not found.");
      if (input.signal?.aborted) {
        await abortSession(sessionId, directory);
        input.signal.throwIfAborted();
      }

      await input.prepare?.(sessionId);
      const messageAccepted = postSessionMessage(
        baseUrl,
        sessionId,
        directory,
        prompt,
        input.attachments,
        input.model,
        input.params,
        input.signal,
        input.harnessRequestId,
      );
      const messageComplete = messageAccepted.then(() => waitForIdle(sessionId, directory, input.signal));

      return { sessionId, messageAccepted, messageComplete };
    };

    return withServerUrl(createAndPrompt);
  };

  const sendSessionMessage = (input: OpencodeSessionMessageInput) => {
    const directory = input.cwd?.trim() || process.cwd();
    const prompt = input.prompt.trim();

    const admitted = withServerUrl((baseUrl) =>
      postSessionMessage(
        baseUrl,
        input.sessionId,
        directory,
        prompt,
        input.attachments,
        input.model,
        input.params,
        input.signal,
        input.harnessRequestId,
      ),
    );

    return {
      messageAccepted: admitted,
      messageComplete: admitted.then(() => waitForIdle(input.sessionId, directory, input.signal)),
    };
  };

  const getSessionMessages = async (sessionId: string, cwd?: string, signal?: AbortSignal) => {
    const directory = cwd?.trim() || process.cwd();

    const fetchMessages = async (baseUrl: string) => {
      const headers = buildHeaders(directory);
      const messages: SessionMessageInfo[] = [];
      let cursor: string | null | undefined;
      do {
        const url = new URL(buildRequestUrl(baseUrl, `/api/session/${sessionId}/message`, directory));
        if (cursor) url.searchParams.set("cursor", cursor);
        else url.searchParams.set("order", "asc");
        const { response, text, parsed } = await requestJson<SessionMessagesResponse>(deps.fetcher, url.href, {
          method: "GET",
          headers,
          signal,
        });
        requireResponseOk(response, text, "OpenCode getSessionMessages failed");
        if (!parsed || !Array.isArray(parsed.data)) throw new Error("OpenCode returned invalid session messages.");
        messages.push(...parsed.data);
        cursor = parsed.cursor?.next;
      } while (cursor);
      return toSessionSnapshot(messages);
    };

    return withServerUrl(fetchMessages, { retry: true });
  };

  const abortSession = async (sessionId: string, cwd?: string) => {
    const directory = cwd?.trim() || process.cwd();

    const abortRunningSession = async (baseUrl: string) => {
      const headers = buildHeaders(directory);
      const url = buildRequestUrl(baseUrl, `/api/session/${sessionId}/interrupt`, directory);

      const { response, text } = await requestJson<boolean>(deps.fetcher, url, {
        method: "POST",
        headers,
      });

      requireResponseOk(response, text, "OpenCode session.abort failed");
    };

    return withServerUrl(abortRunningSession, { retry: true });
  };

  const forkSession = async (sessionId: string, cwd?: string, signal?: AbortSignal, messageId?: string) => {
    const directory = cwd?.trim() || process.cwd();
    let beforeMessageId: string | undefined;
    if (messageId) {
      const messages = await getSessionMessages(sessionId, cwd, signal);
      const index = messages.findIndex((message) => ("info" in message ? message.info?.id : undefined) === messageId);
      if (index < 0) throw new Error("The selected reply is missing from OpenCode history.");
      const successor = messages[index + 1];
      beforeMessageId =
        successor && ("info" in successor ? (successor.info?.nativeId ?? successor.info?.id) : undefined);
      signal?.throwIfAborted();
    }
    return withServerUrl(async (baseUrl) => {
      const result = await requestJson<{ data: { id: string } }>(
        deps.fetcher,
        buildRequestUrl(baseUrl, `/api/session/${encodeURIComponent(sessionId)}/fork`, directory),
        {
          method: "POST",
          headers: buildHeaders(directory),
          body: beforeMessageId ? { before: beforeMessageId } : {},
          signal,
        },
      );
      requireResponseOk(result.response, result.text, "OpenCode session.fork failed");
      if (!result.parsed?.data.id) throw new Error("OpenCode did not return the forked session.");
      return result.parsed.data.id;
    });
  };

  const { listPendingQuestions, replyQuestion } = createQuestionApi({
    fetcher: deps.fetcher,
    withServerUrl,
    checkServer,
  });

  return {
    getAuthentication: createOpencodeAuthentication({ fetcher: deps.fetcher, withServerUrl }).getAuthentication,
    getModelCatalog,
    dispose,
    cancelPendingStartup,
    withRequest,
    startSession,
    sendSessionMessage,
    ...createSessionDiscovery(deps.fetcher, withServerUrl),
    getSessionMessages,
    abortSession,
    forkSession,
    listPendingQuestions,
    replyQuestion,
    ...createCommandApi({ fetcher: deps.fetcher, withServerUrl }),
    ...createSteeringApi({ fetcher: deps.fetcher, withServerUrl }),
  };
};
