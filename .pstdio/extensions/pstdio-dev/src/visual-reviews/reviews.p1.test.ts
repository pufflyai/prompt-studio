import { expect, test } from "bun:test";
import { parseGallery } from "./import-gallery";
import { catalog, decisionFor, digest, screenshot } from "./reviews";

const png = "data:image/png;base64,iVBORw0KGgo=";
const data = [["Board", "17", "Check actions", "build A", ["board|Overview"]]];
const html = `const data=${JSON.stringify(data)},images=${JSON.stringify({ board: png })};`;

test("import preserves the PR and caption and binds decisions to the exact evidence", () => {
  const { rows, files } = parseGallery(html);
  const review = catalog(rows)[0]!;
  expect(review).toMatchObject({ pr: 17, images: [{ label: "Overview", hash: digest(png) }] });
  expect(files.get(digest(png))).toBe(png);
  expect(decisionFor([review], review.fingerprint, "approved")).toEqual({ status: "approved" });
  const replacement = catalog([{ ...rows[0], source: "build B" }]);
  expect(() => decisionFor(replacement, review.fingerprint, "approved")).toThrow("changed");
  expect(catalog([{ ...rows[0], images: [{ label: "Overview", hash: digest("new") }] }])[0]?.fingerprint).not.toBe(
    review.fingerprint,
  );
});

test("rejection requires feedback and preserves trimmed comments", () => {
  const reviews = catalog(parseGallery(html).rows);
  const decide = (status: string, comment?: string) => decisionFor(reviews, reviews[0]!.fingerprint, status, comment);
  expect(() => decide("rejected", " \n")).toThrow("comment");
  expect(() => decide("rejected", "a".repeat(2001))).toThrow("comment");
  expect(() => decide("unknown")).toThrow();
  expect(decide("rejected", "  Clip less  ")).toEqual({ status: "rejected", comment: "Clip less" });
});

test("invalid inputs cannot select files or load remote screenshots", () => {
  const { rows } = parseGallery(html);
  expect(() => catalog([...rows, ...rows])).toThrow();
  expect(() => catalog([{ ...rows[0], images: [{ label: "Bad", hash: "../anything" }] }])).toThrow();
  expect(() => parseGallery(html.replace(png, "https://invalid.example/test"))).toThrow();
  expect(() => screenshot(png, digest("different"))).toThrow();
});

test("the project stores one decision per evidence set and refuses stale writes", async () => {
  const { reviewCommands } = await import("./commands");
  const { rows } = parseGallery(html);
  const records = new Map<string, { value: unknown; revision: string; exists: boolean }>();
  const ctx = {
    extensionFiles: { exists: () => true, readText: () => JSON.stringify(rows) },
    storage: {
      scope: ({ type }: { type: string }) => {
        expect(type).toBe("project");
        return {
          ids: { create: () => crypto.randomUUID() },
          records: {
            id: (id: string) => id,
            readMany: (ids: string[]) => ids.map((id) => records.get(id) ?? { exists: false, revision: "empty" }),
            commitIfCurrent: ({
              edits: [edit],
            }: {
              edits: { recordId: string; replace: unknown; expectedRevision: string }[];
            }) => {
              if ((records.get(edit!.recordId)?.revision ?? "empty") !== edit!.expectedRevision) return null;
              records.set(edit!.recordId, { exists: true, revision: crypto.randomUUID(), value: edit!.replace });
              return true;
            },
          },
        };
      },
    },
    events: { emit: async () => {} },
  } as unknown as Parameters<(typeof reviewCommands)["visual-reviews.list"]["run"]>[0];
  const list = () => reviewCommands["visual-reviews.list"].run(ctx, {});
  const save = reviewCommands["visual-reviews.decide"].run;
  const [before] = await list();
  const choice = {
    fingerprint: before!.fingerprint,
    revision: before!.revision,
    status: "rejected",
    comment: "Crop less",
  };
  await save(ctx, choice);
  const [rejected] = await list();
  expect(rejected!.decision).toEqual({ status: "rejected", comment: "Crop less" });
  await expect(save(ctx, { ...choice, status: "approved" })).rejects.toThrow("Another review");
  await save(ctx, { ...choice, status: "approved", revision: rejected!.revision });
  expect((await list())[0]?.decision).toEqual({ status: "approved" });
  rows[0]!.source = "next commit";
  expect((await list())[0]?.decision).toBeNull();
});
