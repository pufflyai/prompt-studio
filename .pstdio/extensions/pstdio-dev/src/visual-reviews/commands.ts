import { defineCommand, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { reviewsChanged } from "./events";
import { catalog, decisionFor, imagePath, manifest, screenshot } from "./reviews";
import type { Decision, Review } from "./types";

const gallery = async (ctx: ExtensionContextBase) => {
  const files = ctx.extensionFiles;
  if (!files || !(await files.exists(manifest))) return [];
  return catalog(JSON.parse(await files.readText(manifest)));
};

const key = (fingerprint: string) => `visual-review:${fingerprint}`;
export const reviewCommands = {
  "visual-reviews.list": defineCommand({
    id: "visual-reviews.list",
    title: "List visual reviews",
    readOnly: true,
    cli: true,
    async run(ctx): Promise<Review[]> {
      const rows = await gallery(ctx);
      if (!rows.length) return [];
      const { records } = ctx.storage.scope({ type: "project" });
      const saved = await records.readMany(rows.map((row) => records.id(key(row.fingerprint))));
      return rows.map((row, index) => {
        const record = saved[index]!;
        return {
          ...row,
          revision: record.revision,
          decision: record.exists && !record.deleted ? (record.value as Decision) : null,
        };
      });
    },
  }),
  "visual-reviews.image": defineCommand({
    id: "visual-reviews.image",
    title: "Read a review screenshot",
    readOnly: true,
    params: { hash: params.text({ required: true }) },
    async run(ctx, { hash }) {
      const path = imagePath(hash);
      const rows = await gallery(ctx);
      if (!ctx.extensionFiles || !rows.some((row) => row.images.some((image) => image.hash === hash)))
        throw new Error("Refresh to load the latest gallery.");
      return screenshot(await ctx.extensionFiles.readText(path), hash);
    },
  }),
  "visual-reviews.decide": defineCommand({
    id: "visual-reviews.decide",
    title: "Save a visual review decision",
    params: {
      fingerprint: params.text({ required: true }),
      revision: params.text({ required: true }),
      status: params.text({ required: true }),
      comment: params.text({}),
    },
    async run(ctx, { fingerprint, revision, status, comment }) {
      const choice = decisionFor(await gallery(ctx), fingerprint, status, comment);
      const { records, ids } = ctx.storage.scope({ type: "project" });
      const committed = await records.commit({
        operationId: ids.create(),
        edits: [{ recordId: records.id(key(fingerprint)), expectedRevision: revision, replace: choice }],
      });
      if (committed.state === "refused")
        throw new Error("Another review was saved. Refresh and check it before deciding again.");
      await ctx.events.emit(reviewsChanged, {});
      return choice;
    },
  }),
};
