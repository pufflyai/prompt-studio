import type { Store } from "../store/store";
import { canonicalOf } from "./state";

export const pageRecordsOf = (store: Pick<Store, "bucket">, bucket: number) =>
  store.bucket(bucket).flatMap((record) => {
    const canon = canonicalOf(record);
    return canon
      ? [
          {
            id: canon.id,
            kind: canon.kind,
            val: canon.val,
            stamps: canon.stamps,
            texts: canon.texts,
            rev: canon.rev,
            deleted: canon.deleted,
          },
        ]
      : [];
  });
