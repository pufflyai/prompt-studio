import type { OrderedBatch, Replica } from "pstdio-records";
import type { MemoryRecordsFixture } from "./memory-records";

// Only the ordered delivery is simulated. Both replicas independently author and
// apply real batches, including conditional refusals and pending deletions.
const takeBatch = async (replica: Replica) => {
  const queued = Promise.withResolvers<OrderedBatch>();
  replica.orderer = {
    push(counter, saves) {
      queued.resolve({ device: replica.device, counter, saves, seq: replica.meta().appliedSeq + 1 });
    },
  };
  replica.online = true;
  try {
    replica.flush();
    await replica.store.durable();
    return await queued.promise;
  } finally {
    replica.online = false;
    replica.orderer = null;
  }
};

export const pairDevices = (
  open: () => { fixture: MemoryRecordsFixture; replica: Replica; ready: () => Promise<void> },
) => {
  const first = open(),
    second = open();
  const devices = [first.fixture.storage, second.fixture.storage] as const;
  let tail = Promise.resolve();
  let closed = false;
  const deliver = async () => {
    for (const { replica } of [first, second]) {
      await Promise.all([first.ready(), second.ready()]);
      while (replica.pendingCount()) {
        const batch = await takeBatch(replica);
        for (const target of [first, second]) target.replica.applyBatches([structuredClone(batch)]);
        await Promise.all([first.ready(), second.ready()]);
      }
    }
  };
  return {
    devices,
    merge() {
      if (closed) return Promise.reject(new Error("Memory Records are closed"));
      tail = tail.then(deliver);
      return tail;
    },
    async close() {
      closed = true;
      try {
        await tail;
      } finally {
        await Promise.all([first.fixture.close(), second.fixture.close()]);
      }
    },
  };
};
