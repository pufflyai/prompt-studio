import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type {
  HarnessAttachment,
  HarnessEventSink,
  HarnessProvider,
  HarnessResumeInput,
  HarnessSession,
  HarnessStartInput,
  SessionMessage,
  SessionMessagePart,
} from "@pstdio/sdk/extensions";
import { l10n, reconcileMessageHistory } from "@pstdio/sdk/extensions";
import { createAsyncQuestionSession } from "./async-question-session";
import {
  DEFAULT_LONG_STREAM,
  LONG_STREAM_ACTIVITY_TRIGGER,
  LONG_STREAM_PROMPT_TRIGGER,
  type LongStreamShape,
  replayLongStream,
} from "./long-stream-replay";

const EXIT_DELAY_MS = 50;
const QUESTION_PROMPT_TRIGGER = "__fake_question_prompt__";
const HOLD_PROMPT_TRIGGER = "__fake_hold__";
// Tests end a held run by writing this file into the session folder.
const HOLD_RELEASE_FILE = ".fake-hold-release";
const USER_ECHO_PROMPT_TRIGGER = "__fake_user_echo__";
const USER_ECHO_RELEASE_FILE = ".fake-user-echo-release";

const createQuestionToolPart = () => {
  const part = {
    type: "tool",
    tool: "question",
    actionType: "execute",
    status: "completed",
    state: {
      status: "completed",
      input: {
        tool: "question",
        questions: [
          {
            id: "language",
            type: "single_choice",
            question: "Which language do you want to use?",
            options: ["TypeScript", "Python", "Go"],
            required: true,
          },
        ],
      },
    },
  } satisfies SessionMessagePart;

  return part;
};

const attachmentParts = (attachments: HarnessAttachment[] = []) =>
  attachments.map((attachment) => ({
    type: "file" as const,
    fileId: attachment.fileId,
    filename: attachment.fileName,
    mediaType: attachment.mimeType ?? undefined,
    size: attachment.sizeBytes,
    url: attachment.url,
  }));

const createMessage = (input: {
  agentSessionId: string;
  index: number;
  role: SessionMessage["role"];
  text: string;
  attachments?: HarnessAttachment[];
}) => {
  const message = {
    id: `${input.agentSessionId}-msg-${input.index}`,
    role: input.role,
    parts: [{ type: "text" as const, text: input.text }, ...attachmentParts(input.attachments)],
    index: input.index,
  } satisfies SessionMessage;

  return message;
};

const createQuestionMessage = (agentSessionId: string, index: number) => {
  const message = {
    id: `${agentSessionId}-msg-${index}`,
    role: "assistant",
    parts: [createQuestionToolPart()],
    index,
  } satisfies SessionMessage;

  return message;
};

const buildStartMessages = (agentSessionId: string, input: HarnessStartInput) => {
  const userMessage = createMessage({
    agentSessionId,
    index: 0,
    role: "user",
    text: input.prompt,
    attachments: input.attachments,
  });
  if (input.prompt.includes(QUESTION_PROMPT_TRIGGER)) {
    return [userMessage, createQuestionMessage(agentSessionId, 1)];
  }

  return [
    userMessage,
    createMessage({
      agentSessionId,
      index: 1,
      role: "assistant",
      text: `Fake Agent: completed "${input.prompt}"`,
    }),
  ];
};

const buildResumeMessages = (input: HarnessResumeInput, startIndex: number) => [
  createMessage({
    agentSessionId: input.agentSessionId,
    index: startIndex,
    role: "user",
    text: input.prompt,
    attachments: input.attachments,
  }),
  createMessage({
    agentSessionId: input.agentSessionId,
    index: startIndex + 1,
    role: "assistant",
    text: `Fake Agent: follow-up "${input.prompt}"`,
  }),
];

const pushMessages = (events: HarnessEventSink, startIndex: number, messages: SessionMessage[]) => {
  for (const [offset, message] of messages.entries()) {
    events.push({
      op: "add",
      path: `/messages/${startIndex + offset}`,
      value: message,
    });
  }
};

const delay = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

const waitForRelease = async (cwd: string | undefined, signal: AbortSignal, releaseFile = HOLD_RELEASE_FILE) => {
  while (!signal.aborted && !(cwd && existsSync(join(cwd, releaseFile)))) await delay(EXIT_DELAY_MS);
};

// The session runs until its work finishes, or until it is stopped.
const createSession = (
  agentSessionId: string,
  run: (signal: AbortSignal) => Promise<unknown> = () => delay(EXIT_DELAY_MS),
) => {
  const controller = new AbortController();
  let resolveDone!: (value: { status: "completed" | "cancelled" }) => void;
  const done = new Promise<{ status: "completed" | "cancelled" }>((resolve) => {
    resolveDone = resolve;
  });
  void run(controller.signal).then(() => {
    if (!controller.signal.aborted) resolveDone({ status: "completed" });
  });

  const session = {
    agentSessionId,
    done,
    stop: () => {
      if (controller.signal.aborted) return;
      controller.abort();
      resolveDone({ status: "cancelled" });
    },
    timeoutStrategy: "activity",
  } satisfies HarnessSession;

  return session;
};

const replayUserEcho = (
  agentSessionId: string,
  input: Pick<HarnessStartInput, "cwd" | "events">,
  messages: SessionMessage[],
  index: number,
) => {
  const confirmed = { ...messages[index], createdAt: messages[index].createdAt ?? Date.now() };
  const optimistic = { ...confirmed, id: `optimistic-${confirmed.id}` };
  messages[index] = optimistic;
  pushMessages(input.events, index, [optimistic]);
  return createSession(agentSessionId, async (signal) => {
    await waitForRelease(input.cwd, signal, USER_ECHO_RELEASE_FILE);
    if (signal.aborted) return;
    rmSync(join(input.cwd!, USER_ECHO_RELEASE_FILE), { force: true });
    messages[index] = confirmed;
    input.events.push({ op: "replace", path: `/messages/${index}`, value: confirmed });
    pushMessages(input.events, index + 1, messages.slice(index + 1));
  });
};

export const createFakeHarness = (longStream: LongStreamShape = DEFAULT_LONG_STREAM) => {
  const sessions = new Map<string, SessionMessage[]>();

  const provider = {
    id: "fake",
    label: l10n("harness.fake", "Fake Agent"),

    capabilities: () => ["SessionFork"],
    listModels: () => [{ id: "fake" }],

    start: (_ctx, input) => {
      const agentSessionId = `fake-${randomUUID()}`;
      if (input.prompt.includes(LONG_STREAM_PROMPT_TRIGGER)) {
        const messages: SessionMessage[] = buildStartMessages(agentSessionId, input).slice(0, 1);
        sessions.set(agentSessionId, messages);
        pushMessages(input.events, 0, messages);
        return createSession(agentSessionId, (signal) =>
          replayLongStream({
            agentSessionId,
            startIndex: 1,
            shape: longStream,
            signal,
            activityOnly: input.prompt.includes(LONG_STREAM_ACTIVITY_TRIGGER),
            afterTurnStart: input.prompt.includes(HOLD_PROMPT_TRIGGER)
              ? async (turn) => {
                  // Let browser checks observe the first two responses before the replay advances.
                  if (turn < 2) await waitForRelease(input.cwd, signal, `${HOLD_RELEASE_FILE}-${turn + 1}`);
                }
              : undefined,
            push: (patch) => {
              messages[Number(patch.path.slice("/messages/".length))] = patch.value as SessionMessage;
              input.events.push(patch);
            },
          }),
        );
      }
      const messages = buildStartMessages(agentSessionId, input);

      sessions.set(agentSessionId, messages);
      if (input.prompt.includes(USER_ECHO_PROMPT_TRIGGER)) return replayUserEcho(agentSessionId, input, messages, 0);
      pushMessages(input.events, 0, messages);

      if (input.prompt.includes("__fake_blocking_question__")) {
        return createSession(agentSessionId, async () => {
          await input.questions
            ?.ask({
              id: "language",
              toolUseId: "language",
              questions: [{ question: "Which language do you want to use?" }],
            })
            .catch(() => undefined);
        });
      }
      if (input.prompt.includes("__fake_async_questions__"))
        return createAsyncQuestionSession(agentSessionId, input, messages);
      if (input.prompt.includes(HOLD_PROMPT_TRIGGER))
        return createSession(agentSessionId, (signal) => waitForRelease(input.cwd, signal));
      return createSession(agentSessionId);
    },

    resume: (_ctx, input) => {
      const existing = sessions.get(input.agentSessionId) ?? input.events.getMessages();
      const startIndex = input.messageOffset ?? existing?.length ?? 0;
      if (input.prompt.includes(LONG_STREAM_PROMPT_TRIGGER)) {
        const messages = [...(existing ?? [])];
        const user = createMessage({
          agentSessionId: input.agentSessionId,
          index: startIndex,
          role: "user",
          text: input.prompt,
          attachments: input.attachments,
        });
        messages[startIndex] = user;
        sessions.set(input.agentSessionId, messages);
        pushMessages(input.events, startIndex, [user]);
        return createSession(input.agentSessionId, (signal) =>
          replayLongStream({
            agentSessionId: input.agentSessionId,
            startIndex: startIndex + 1,
            shape: longStream,
            signal,
            activityOnly: input.prompt.includes(LONG_STREAM_ACTIVITY_TRIGGER),
            push: (patch) => {
              messages[Number(patch.path.slice("/messages/".length))] = patch.value as SessionMessage;
              input.events.push(patch);
            },
          }),
        );
      }
      const newMessages = buildResumeMessages(input, startIndex);
      const nextMessages = [...(existing ?? [])];

      for (const [offset, message] of newMessages.entries()) {
        nextMessages[startIndex + offset] = message;
      }

      sessions.set(input.agentSessionId, nextMessages);
      if (input.prompt.includes(USER_ECHO_PROMPT_TRIGGER))
        return replayUserEcho(input.agentSessionId, input, nextMessages, startIndex);
      pushMessages(input.events, startIndex, newMessages);

      if (input.prompt.includes("__fake_async_questions__"))
        return createAsyncQuestionSession(input.agentSessionId, input, nextMessages);
      if (input.prompt.includes(HOLD_PROMPT_TRIGGER))
        return createSession(input.agentSessionId, (signal) => waitForRelease(input.cwd, signal));
      return createSession(input.agentSessionId);
    },

    fork: (_ctx, input) => {
      const history = sessions.get(input.agentSessionId) ?? [];
      const boundary = input.messageId
        ? history.findIndex((message) => message.id === input.messageId)
        : history.length - 1;
      if (boundary < 0) throw new Error("Fixture reply not found.");
      const agentSessionId = `fake-${randomUUID()}`;
      sessions.set(agentSessionId, structuredClone(history.slice(0, boundary + 1)));
      return { agentSessionId };
    },
    getMessages: (_ctx, input) => sessions.get(input.agentSessionId) ?? [],
    recoverMessages: (_ctx, input) => reconcileMessageHistory(input),
  } satisfies Omit<HarnessProvider, "ref">;

  return provider;
};
