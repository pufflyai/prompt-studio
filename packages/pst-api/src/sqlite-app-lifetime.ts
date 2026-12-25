// Allocate the close promise before invoking any owner, including synchronous
// callbacks that re-enter shutdown. Keep draining after a failed stop.
export const createSqliteAppLifetime = (label: string, release: () => void | Promise<void>) => {
  const stops = [release];
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= Promise.resolve().then(async () => {
      const failures: unknown[] = [];
      for (const stop of stops.reverse()) {
        try {
          await stop();
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length === 1) throw failures[0];
      if (failures.length) throw new AggregateError(failures, `SQLite ${label} shutdown failed`);
    }));
  const failed = async (error: unknown): Promise<never> => {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], `SQLite ${label} startup and cleanup failed`);
    }
    throw error;
  };
  return { stops, close, failed };
};
