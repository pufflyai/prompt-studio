import type { Records } from "pstdio-api-contracts/extension-kernel";
import { between } from "pstdio-records";
import type { LocalRecordServices, RecordsOwner } from "./types";

export const createRecordPositions =
  (meta: LocalRecordServices["meta"], deviceId: string, assertOwner: (owner: RecordsOwner) => void) =>
  (owner: RecordsOwner) => {
    const positions: Records["positions"] = {
      between(a, b) {
        assertOwner(owner);
        const previous = meta.get("records.position-counter") ?? 0;
        if (
          typeof previous !== "number" ||
          !Number.isSafeInteger(previous) ||
          previous < 0 ||
          previous >= Number.MAX_SAFE_INTEGER
        )
          throw new Error("Invalid records position counter");
        const next = previous + 1;
        meta.set("records.position-counter", next);
        const cycle = 62 ** 5;
        return between(a, b, `${deviceId}:${Math.floor(next / cycle)}`, next % cycle);
      },
    };
    return positions;
  };
