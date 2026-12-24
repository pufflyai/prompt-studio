import { defineCommand, type JsonObject, params, type Records } from "@pstdio/sdk/extensions";

const update = async (records: Records, id: string, at: string, set: JsonObject) => {
  const result = await records.commit({
    operationId: records.ids.create(),
    localGuards: [{ id, at }],
    edits: [{ kind: "observation", id, set }],
  });
  return result.state !== "refused";
};

export const collectionObservation = defineCommand({
  id: "collection-observation",
  title: "Exercise observed collection updates",
  mutating: true,
  async run(ctx) {
    const { records } = ctx.storage;
    const id = "observation-a";
    await records.commit({
      operationId: "observation-seed",
      edits: [{ id, kind: "observation", replace: { title: "Original" } }],
    });
    const old = (await records.get(id))!;
    await update(records, id, old.at, { "/title": "Newer title" });
    const stale = await update(records, id, old.at, { "/title": old.value.title, "/position": "position" });
    const current = (await records.get(id))!;
    const saved = await update(records, id, current.at, { "/position": "position" });
    return { stale, saved, migrationAllowed: await records.canMigrate(), value: (await records.get(id))?.value };
  },
});

export const offlineCollection = defineCommand({
  id: "offline-collection",
  title: "Exercise independent offline collection edits",
  mutating: true,
  params: { action: params.text({ required: true }) },
  async run(ctx, { action }) {
    const { records } = ctx.storage;
    const id = "offline-a";
    if (action === "seed")
      await records.commit({
        operationId: "offline-seed",
        edits: [{ id, kind: "observation", replace: { title: "Original", track: "api", updatedAt: "before" } }],
      });
    let saved: boolean | undefined;
    if (action === "left" || action === "right") {
      const current = (await records.get(id))!;
      saved = await update(records, id, current.at, {
        ...(action === "left" ? { "/title": "Edited" } : { "/track": "ui" }),
        "/updatedAt": action,
      });
    }
    return { value: (await records.get(id))?.value, ...(saved === undefined ? {} : { saved }) };
  },
});
