import type { OrderedRecord } from "pst-sync/records";

export function notifications() {
  const observers = new Set<(ids: string[]) => void>();
  const watch = (receive: (ids: string[]) => void) => {
    observers.add(receive);
    return () => observers.delete(receive);
  };
  const notify = (records: OrderedRecord[]) => {
    if (!records.length) return;
    for (const receive of [...observers]) {
      try {
        receive(records.map((row) => row.recordId));
      } catch {
        // A failed consumer cannot revoke a committed operation or prevent
        // delivery to other consumers. Drop it before the next notification.
        observers.delete(receive);
      }
    }
  };
  return { watch, notify };
}
