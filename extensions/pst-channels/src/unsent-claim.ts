import type { Delivery, DeliveryJournal } from "./delivery";

// Keep evidence only for interrupted claims that never reached the provider. A later
// reconciliation in this process can finish a refused or timed-out rollback safely.
const interrupted = new Map<string, Delivery>();

export const rememberUnsent = (runId: string, previous: Delivery) => {
  interrupted.set(runId, previous);
  const expiry = setTimeout(() => {
    if (interrupted.get(runId) === previous) interrupted.delete(runId);
  }, 15 * 60_000);
  expiry.unref();
};

export const unsentClaim = (current: Delivery) => {
  const previous = current.workerId && interrupted.get(current.workerId);
  if (
    previous &&
    previous.id === current.id &&
    previous.createdAt === current.createdAt &&
    previous.sourceRevision === current.sourceRevision &&
    previous.revision + 1 === current.revision
  )
    return previous;
};

export const restoreClaim = async (
  journal: DeliveryJournal,
  runId: string,
  previous: Delivery,
  write?: Promise<boolean>,
) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    let current = await journal.read(previous.id);
    // A committed claim is safe to restore even if its acknowledgement never arrives.
    if (write && current?.revision === previous.revision) {
      await write.catch(() => undefined);
      current = await journal.read(previous.id);
    }
    if (current?.status !== "sending" || current.workerId !== runId || current.revision !== previous.revision + 1)
      return;
    const { status, attempts, error, retryAt } = previous;
    const restored = { ...current, status, attempts, error, retryAt, revision: current.revision + 1 };
    if (await journal.save(current, restored)) {
      if (interrupted.get(runId) === previous) interrupted.delete(runId);
      return restored;
    }
  }
  throw new Error("Channel delivery restoration refused.");
};
