interface HistoryOwner {
  close(): void | Promise<void>;
}

/** One ordered physical owner, shared by failed construction and normal app shutdown. */
export const createAppHistoryLifetime = (account: HistoryOwner) => {
  let identity: HistoryOwner | undefined;
  let history: HistoryOwner | undefined;
  let closing: Promise<void> | undefined;
  return {
    ownIdentity<T extends HistoryOwner>(owner: T) {
      identity = owner;
      return owner;
    },
    ownHistory<T extends HistoryOwner>(owner: T) {
      history = owner;
      return owner;
    },
    close() {
      closing ??= Promise.resolve().then(async () => {
        const failures: unknown[] = [];
        for (const owner of [history, identity, account]) {
          try {
            await owner?.close();
          } catch (error) {
            failures.push(error);
          }
        }
        if (failures.length === 1) throw failures[0];
        if (failures.length) throw new AggregateError(failures, "Personal history owners failed to close");
      });
      return closing;
    },
  };
};
