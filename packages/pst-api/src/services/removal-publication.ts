/** Publication failure cannot release ownership while byte cleanup is still running. */
export const publishRemoval = async (cleanup: Promise<unknown> | undefined, publish: () => void) => {
  let publicationFailed = false;
  let publicationError: unknown;
  try {
    publish();
  } catch (error) {
    publicationFailed = true;
    publicationError = error;
  }
  try {
    await cleanup;
  } catch (error) {
    if (publicationFailed)
      throw new AggregateError([publicationError, error], "Session publication and cleanup failed");
    throw error;
  }
  if (publicationFailed) throw publicationError;
};
