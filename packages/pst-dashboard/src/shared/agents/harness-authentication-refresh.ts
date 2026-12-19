import type { QueryClient, QueryKey } from "@tanstack/react-query";

export class HarnessAuthenticationRefreshError extends Error {
  readonly firstFailedAt: number;
  constructor(cause: unknown, firstFailedAt: number) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "HarnessAuthenticationRefreshError";
    this.firstFailedAt = firstFailedAt;
  }
}

/** The query cache owns a failure streak, including retries and every mounted consumer. */
export const refreshHarnessAuthentication = async <T>(
  queries: QueryClient,
  queryKey: QueryKey,
  read: () => Promise<T>,
) => {
  try {
    return await read();
  } catch (error) {
    const state = queries.getQueryState(queryKey);
    const previous = [state?.error, state?.fetchFailureReason].find(
      (failure) => failure instanceof HarnessAuthenticationRefreshError,
    );
    throw new HarnessAuthenticationRefreshError(error, previous?.firstFailedAt ?? Date.now());
  }
};
