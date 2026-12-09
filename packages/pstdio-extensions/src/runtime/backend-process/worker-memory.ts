export const createWorkerMemory = () => {
  const memory = {
    last: 0,
    peak: 0,
    record(rss: number) {
      memory.last = rss;
      memory.peak = Math.max(memory.peak, rss);
    },
  };
  return memory;
};
