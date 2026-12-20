import { isDeepStrictEqual } from "node:util";
import type { RecordState, Store } from "pstdio-records";
import { boardPages } from "./boards";
import { documentPages } from "./documents";
import type { RecordPlan } from "./record-stage";
import { skillKind, skillPages } from "./skills";

export const localKinds = (plan: RecordPlan) => [
  "core/preference",
  ...plan.documents.flatMap((d) => [d.kind, d.artifactKind]),
  ...new Set(plan.boards.map((b) => b.fullKind)),
  ...(plan.skillCount ? [skillKind] : []),
];
export const stageLocalItems = async (store: Store, plan: RecordPlan) => {
  const prefix = Number(store.meta().legacy?.localItems ?? 0);
  const localOnlyKinds = localKinds(plan);
  if (prefix && !isDeepStrictEqual(store.meta().legacy?.localOnlyKinds, localOnlyKinds))
    throw new Error("Invalid staged local-only ownership");
  let offset = 0;
  const stage = (puts: RecordState[]) => {
    const localItems = offset + puts.length;
    if (offset >= prefix) {
      if (new Set(puts.map((p) => p.id)).size !== puts.length || puts.some((p) => store.get(p.id)))
        throw new Error("Legacy local item collides with an existing record");
      store.commit({ puts, meta: { legacy: { ...store.meta().legacy, localItems, localOnlyKinds } } });
    } else if (localItems > prefix) throw new Error("Incomplete staged local item page");
    for (const row of puts)
      if (!isDeepStrictEqual(store.get(row.id), row)) throw new Error("Staged local item verification failed");
    offset = localItems;
  };
  for await (const page of boardPages(store, plan.source, plan.boards)) stage(page);
  for await (const page of skillPages(store, plan)) stage(page);
  for await (const page of documentPages(store, plan)) stage(page);
  if (offset < prefix) throw new Error("Unexpected staged local items");
};
