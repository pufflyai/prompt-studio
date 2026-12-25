// Storage binds a cursor to a revision. A concurrent write invalidates the
// whole set of pages, so restart the read instead of retrying the same cursor.
export async function withFreshCursor<T>(read: (restart: boolean) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read(attempt > 0);
    } catch (error) {
      if (
        attempt >= 2 ||
        !(error instanceof Error) ||
        !["model_read_stale", "Query cursor is stale; restart the query"].includes(error.message)
      ) {
        throw error;
      }
    }
  }
}
