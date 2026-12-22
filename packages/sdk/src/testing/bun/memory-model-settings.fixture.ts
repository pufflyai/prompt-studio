import { LocalOrderer, openStore, ReadModelEngine, Replica } from "pstdio-records";
import type { MemoryRecordModelInputs } from "./memory-read-model-input-types";

/** An independent real setting owner; token checks read only its four-field Store metadata. */
export const modelSettingOwner = () => {
  const store = openStore({ path: ":memory:", schema: { "test.settings/options": {} } });
  const replica = new Replica({ store, device: "settings-device", schema: store.schema });
  replica.orderer = new LocalOrderer();
  let block: (() => Promise<void>) | undefined;
  let released = 0;
  const port: MemoryRecordModelInputs = {
    async capture() {
      await store.durable();
      const current = store.get("test.settings:options");
      if (!current || !Array.isArray(current.val.options)) throw new Error("Setting owner is unavailable");
      const parameters = { statuses: structuredClone(current.val.options) };
      const revision = { ...ReadModelEngine.sourceClock(store) };
      const held = block;
      block = undefined;
      await held?.();
      return {
        parameters,
        revision,
        async close() {
          released++;
        },
      };
    },
    check(revision) {
      const actual = ReadModelEngine.sourceClock(store);
      if (
        revision.instance !== actual.instance ||
        revision.generation !== actual.generation ||
        revision.epoch !== actual.epoch ||
        revision.stateId !== actual.stateId
      )
        throw Object.assign(new Error("model_read_stale"), { code: "model_read_stale" });
    },
    watch(_bundle, changed) {
      return replica.on((event) => {
        if (event.kinds.includes("test.settings/options")) changed();
      });
    },
  };
  return {
    store,
    port,
    hold(work: () => Promise<void>) {
      block = work;
    },
    get released() {
      return released;
    },
    async write(options: string[]) {
      const saved = replica.saveValue("test.settings:options", "test.settings/options", { options });
      if (saved) await replica.outcome(saved.id);
      await store.durable();
    },
    async close() {
      await store.durable();
      store.close();
    },
  };
};
