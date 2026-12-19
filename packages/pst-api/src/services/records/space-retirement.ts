/** Project retirement and full-home close share physical ownership of the same Records files. */
export const createRecordSpaceRetirement = (input: {
  drain(projectId?: string): Promise<void>;
  stop(): void;
  afterClose(): Promise<void>;
}) => {
  const projects = new Map<string, Promise<void>>();
  let closeJob: Promise<void> | undefined;
  return {
    get closed() {
      return closeJob !== undefined;
    },
    isClosing: (projectId: string) => projects.has(projectId),
    closeProject(projectId: string) {
      if (closeJob) return closeJob;
      const current = projects.get(projectId);
      if (current) return current;
      const job = Promise.resolve()
        .then(() => input.drain(projectId))
        .finally(() => {
          if (projects.get(projectId) === job) projects.delete(projectId);
        });
      projects.set(projectId, job);
      return job;
    },
    close() {
      if (closeJob) return closeJob;
      const pending = [...projects.values()];
      closeJob = Promise.resolve().then(async () => {
        const failures = (await Promise.allSettled(pending)).flatMap((result) =>
          result.status === "rejected" ? [result.reason] : [],
        );
        try {
          await input.drain();
        } catch (error) {
          failures.push(error);
        }
        try {
          await input.afterClose();
        } catch (error) {
          failures.push(error);
        }
        if (failures.length === 1) throw failures[0];
        if (failures.length) throw new AggregateError(failures, "Records home cleanup failed");
      });
      input.stop();
      return closeJob;
    },
  };
};
