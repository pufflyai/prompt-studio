import { mkdir, open, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { extensionResourceRefSchema } from "pstdio-api-contracts";
import { z } from "zod";
import { writeDurableRecord } from "../../lib/durable-record";

export const workspaceMergeSnapshotSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  name: z.string(),
  workspace_shorthand: z.string(),
  provider_id: z.literal("pstdio.worktree"),
  execution_kind: z.literal("local"),
  root_path: z.string(),
  branch: z.string(),
  anchors_json: z.array(extensionResourceRefSchema),
  created_at: z.string(),
  updated_at: z.string(),
});

const gitSha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const receiptSchema = z.strictObject({
  operation: z.string().uuid(),
  workspace: workspaceMergeSnapshotSchema,
  repo: z.string(),
  worktreePath: z.string(),
  targetRef: z.string().startsWith("refs/heads/"),
  before: gitSha,
  sourceSha: gitSha,
  commitSha: gitSha.optional(),
});
type Receipt = z.infer<typeof receiptSchema>;
export type WorkspaceMergeSnapshot = z.infer<typeof workspaceMergeSnapshotSchema>;

const syncDirectory = async (directory: string) => {
  if (process.platform === "win32") return;
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

export const createWorkspaceMergeReceipts = (storageRoot: string) => {
  const root = join(storageRoot, "workspace-merge-receipts");
  const directory = (projectId: string) => join(root, Buffer.from(projectId).toString("base64url"));
  const pending = (projectId: string, operation: string) =>
    join(directory(projectId), `${z.string().uuid().parse(operation)}.pending.json`);
  const completed = (projectId: string, commitSha: string) =>
    join(directory(projectId), `${gitSha.parse(commitSha)}.json`);
  const save = async (path: string, receipt: Receipt) => {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await syncDirectory(storageRoot);
    await syncDirectory(root);
    await writeDurableRecord(path, JSON.stringify(receiptSchema.parse(receipt)));
  };
  return {
    prepare: (receipt: Receipt) => save(pending(receipt.workspace.project_id, receipt.operation), receipt),
    async finalize(receipt: Receipt & { commitSha: string }) {
      await save(completed(receipt.workspace.project_id, receipt.commitSha), receipt);
      await rm(pending(receipt.workspace.project_id, receipt.operation), { force: true }).catch(() => {});
    },
    async findByCommit(projectId: string, commitSha: string) {
      const text = await readFile(completed(projectId, commitSha), "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      return text === null ? null : receiptSchema.parse(JSON.parse(text));
    },
    remove: (projectId: string, operation: string) => rm(pending(projectId, operation), { force: true }),
    // Receipts belong to the local project copy, independently of workspace cleanup.
    removeProject: (projectId: string) => rm(directory(projectId), { recursive: true, force: true }),
  };
};
