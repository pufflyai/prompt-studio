import { createHash } from "node:crypto";
import { type Preview, readPreview } from "./preview";
import { commentLimit, type Decision, type Evidence, historyLimit } from "./types";

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const manifest = "visual-reviews/gallery.json";
export const imagePath = (hash: string) => {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid screenshot ID.");
  return `visual-reviews/${hash}.txt`;
};

export const screenshot = (value: string, hash: string) => {
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value) || digest(value) !== hash)
    throw new Error("The screenshot is missing or damaged. Import the gallery again.");
  return value;
};

const label = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing gallery text.");
  return value;
};

export interface Submission {
  updated?: boolean;
  fingerprint: string;
  source: string;
  at?: string;
  changes?: string;
}

export interface Entry extends Evidence {
  submissions?: Submission[];
  preview?: Preview;
  // The session that handed off this review and merges it once approved.
  session?: string;
}

export const catalog = (rows: unknown) => {
  if (!Array.isArray(rows) || rows.length > 100) throw new Error("Expected a gallery of up to 100 pull requests.");
  const seen = new Set<number>();
  return rows.map(({ pr, title, description, source, images, preview, session, submissions }: Entry) => {
    if (!Number.isSafeInteger(pr) || pr < 1 || seen.has(pr)) throw new Error("Invalid or duplicate pull request.");
    seen.add(pr);
    if (!Array.isArray(images) || !images.length) throw new Error(`No screenshots for PR #${pr}.`);
    const evidence = {
      pr,
      title: label(title),
      description: label(description),
      source: label(source),
      images: images.map((item) => {
        imagePath(item.hash);
        return { hash: item.hash, label: label(item.label) };
      }),
    };
    // Renewing a temporary link must not reset a reviewer's decision.
    const fingerprint = digest(JSON.stringify(evidence));
    const history = submissions?.slice(0, historyLimit).map((item, index) => {
      if (!/^[a-f0-9]{64}$/.test(item.fingerprint)) throw new Error("Invalid review history.");
      return {
        updated: item.updated === true || index < submissions.length - 1,
        fingerprint: item.fingerprint,
        source: label(item.source),
        at: item.at && label(item.at),
        changes: item.changes && label(item.changes),
      };
    });
    // Older galleries have no submission dates. Keep their original decision keys.
    const timeline = history?.[0]?.fingerprint === fingerprint ? history : [{ fingerprint, source, updated: false }];
    return { ...evidence, preview: readPreview(preview), session, fingerprint, submissions: timeline };
  });
};

export const decisionFor = (
  rows: ReturnType<typeof catalog>,
  fingerprint: string,
  status: string,
  comment?: string,
): Decision => {
  if (!rows.some((row) => row.fingerprint === fingerprint))
    throw new Error("The evidence changed. Check the latest screenshots before reviewing.");
  if (status === "approved" || status === "implemented") return { status };
  if (status !== "rejected" && status !== "changes-requested") throw new Error("Invalid review status.");
  const reason = comment?.trim();
  if (!reason || reason.length > commentLimit) throw new Error(`Enter a comment of 1–${commentLimit} characters.`);
  return { status, comment: reason };
};
