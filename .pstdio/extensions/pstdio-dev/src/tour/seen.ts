const key = "psdev.tour.seen.v2";

export const createSeenTours = (storage: () => Pick<Storage, "getItem" | "setItem">) => {
  const seen = new Set<string>();
  try {
    const saved: unknown = JSON.parse(storage().getItem(key) ?? "[]");
    if (Array.isArray(saved)) {
      for (const id of saved) if (typeof id === "string") seen.add(id);
    }
  } catch {
    // Invalid or unavailable storage starts a fresh page session.
  }
  return {
    has: (id: string) => seen.has(id),
    mark(id: string) {
      seen.add(id);
      try {
        storage().setItem(key, JSON.stringify([...seen]));
      } catch {
        // Keep completion in memory when the browser blocks writes.
      }
    },
  };
};
