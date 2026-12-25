import type { SessionsRouteDeps } from "./deps";
import { validateRecoveredQuestionReply } from "./live-question-reply";
import { type DispatchContext, prepareExistingDispatch } from "./session-scheduler-internals";
import type { ActiveSession } from "./session-store";

export const reserveQuestionDispatch = async (
  deps: SessionsRouteDeps,
  context: DispatchContext,
  live: ActiveSession | null,
) => {
  const { session, signal, questionResponse } = context;
  signal?.throwIfAborted();
  await validateRecoveredQuestionReply(deps, session.id, session.status, live, questionResponse!);
  return prepareExistingDispatch(deps, context);
};
