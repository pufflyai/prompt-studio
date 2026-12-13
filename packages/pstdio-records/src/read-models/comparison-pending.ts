import type { DictionaryFault, DictionaryHead } from "./comparison-state";
import type { ModelProfiles } from "./profiles";

/** A never-delivered shadow can discard an unavailable class without renaming any surviving class. */
export const drainPendingFault = async (
  profiles: ModelProfiles,
  head: DictionaryHead,
  fault: DictionaryFault,
  signal: AbortSignal,
) => {
  const { dictionary, tree } = profiles;
  const { store, statements } = dictionary;
  for (;;) {
    signal.throwIfAborted();
    const result = store.readModelPlan(() => {
      signal.throwIfAborted();
      const current = dictionary.head(head.key);
      if (current?.pending !== fault.gen || current.health !== head.health) return "changed";
      const node = statements
        .get(`SELECT id,byte_length FROM rm_dictionary_nodes
        WHERE gen=? AND sha256=? ORDER BY id LIMIT 1`)
        .get(fault.gen, fault.sha256) as {
        id: number;
        byte_length: number;
      } | null;
      if (!node) {
        statements
          .get("DELETE FROM rm_dictionary_faults WHERE key=? AND gen=? AND sha256=?")
          .run(head.key, fault.gen, fault.sha256);
        return "done";
      }
      if (node.byte_length !== fault.byte_length) throw new Error("Conflicting shadow class identity");
      const uses = statements
        .get(`SELECT u.use_id,p.model,p.item FROM rm_dictionary_uses u
        LEFT JOIN rm_profile_item_uses p ON p.use_id=u.use_id
        WHERE u.gen=? AND u.node=? ORDER BY u.use_id LIMIT 500`)
        .all(fault.gen, node.id) as {
        use_id: string;
        model: string | null;
        item: string | null;
      }[];
      if (!uses.length) throw new Error("A shadow class lost its reservation evidence");
      for (const use of uses) {
        if (use.model !== null) {
          statements
            .get(`INSERT INTO rm_dirty VALUES(?,?,(SELECT generation FROM rm_clock WHERE id=1))
            ON CONFLICT(model,item) DO UPDATE SET version=max(rm_dirty.version,excluded.version)`)
            .run(use.model, use.item);
          statements.get("UPDATE rm_models SET ready=0,stamp=stamp+1 WHERE id=?").run(use.model);
          statements.get("DELETE FROM rm_profile_item_uses WHERE use_id=?").run(use.use_id);
        }
        tree.release(use.use_id);
      }
      return "more";
    });
    if (result !== "more") return result === "done";
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};
