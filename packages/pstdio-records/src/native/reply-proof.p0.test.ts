import { expect, test } from "bun:test";
import { BUCKETS } from "../store/types";
import { NativeEngine } from "./engine";
import { coreNativeFixture } from "./engine.fixture";
import { encodeNativeState, withNativeDocument } from "./graph";

for (const mode of ["recorded", "new"] as const)
  for (const change of ["terminal", "refound", "same-epoch-reset", "unchanged"] as const)
    test(`${mode} Native reply rechecks actual facts after physical durability (${change})`, async () => {
      const f = await coreNativeFixture();
      const durable = f.store.durable.bind(f.store);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let held = false;
      let armed = false;
      let turns = 0;
      const engine = new NativeEngine({
        replica: f.replica,
        files: f.files,
        finalize: async (request, mutate) => {
          turns++;
          const result = await f.finalize(request, mutate);
          armed = true;
          return result;
        },
      });
      f.store.durable = async () => {
        const shouldHold = armed && !held;
        if (shouldHold) held = true;
        await durable();
        if (!shouldHold) return;
        entered.resolve();
        await release.promise;
      };
      try {
        const update =
          mode === "recorded"
            ? f.update
            : withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
                document.clientID = f.opened.context.writer.clientID;
                document.getText("t").insert(4, "B");
                return encodeNativeState(document);
              });
        const input = {
          context: f.opened.context,
          signer: f.signer,
          admission: f.admission,
          memberSequence: mode === "recorded" ? 1 : 2,
          update,
        };
        const reply = engine.submit(input);
        await entered.promise;
        if (change === "terminal") {
          const before = f.replica.meta();
          f.replica.applyBatches([
            {
              seq: before.appliedSeq + 1,
              counter: 1,
              device: "ordinary-other-writer",
              saves: [
                {
                  id: "ordinary-other-writer:delete",
                  device: "ordinary-other-writer",
                  base: before.appliedPos,
                  at: 1,
                  changes: [{ id: f.binding.itemId, kind: f.binding.kind, del: true }],
                },
              ],
            },
          ]);
          await durable();
        }
        if (change === "refound") {
          await f.replica.adopt({
            buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
            records: Array.from({ length: BUCKETS }, (_, bucket) => f.replica.pageRecords(bucket)).flat(),
            upToSeq: 0,
            upToPos: 0,
            epoch: f.replica.meta().epoch + 1,
            manifest: "ordinary-refound",
            relayStateId: "ordinary-refound",
            pages: {},
            devices: {},
            refound: true,
          });
        }
        if (change === "same-epoch-reset") {
          const before = f.store.meta();
          f.store.reset({ puts: [...f.store.scanAll()] });
          await durable();
          expect(f.store.meta()).toEqual(before);
        }
        release.resolve();
        let expected: "ready" | "retired" | "unknown" = "ready";
        if (change === "terminal") expected = "retired";
        if (change === "refound") expected = "unknown";
        expect((await reply).kind).toBe(expected);
        if (change === "same-epoch-reset") expect(turns).toBeGreaterThan(1);
      } finally {
        release.resolve();
        f.store.durable = durable;
        await engine.close();
        await f.close();
      }
    });
