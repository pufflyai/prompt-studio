import { dirname, join, resolve } from "node:path";
import { readPreview } from "./preview";
import { publish } from "./publish";
import { digest, type Entry } from "./reviews";

interface Handoff {
  pr: number;
  title: string;
  description: string;
  source: string;
  changes?: string;
  images: { path: string; label: string }[];
  previewWorkspaceId?: string;
}

type Renewal = Pick<Handoff, "pr" | "previewWorkspaceId"> & { fingerprint: string };

interface Workspace {
  id: string;
  is_default: boolean;
  root_path: string | null;
  device?: unknown;
}

// A project's default workspace can itself be a linked checkout.
const projectStorage = async () => {
  const workspaces: Workspace[] = await Bun.$`pst workspaces list --json`.quiet().json();
  const workspace = workspaces.find((item) => item.is_default && !item.device && item.root_path);
  const root = workspace?.root_path;
  if (!root) throw new Error("Open this project on this device before publishing a review.");
  const local = await Bun.file(".pstdio/config.json").json();
  const project = await Bun.file(join(root, ".pstdio/config.json")).json();
  if (!local.project_id || project.project_id !== local.project_id || project.workspace_id !== workspace.id)
    throw new Error("Run the handoff from a worktree linked to the review project.");
  return join(root, ".pstdio/extension-storage/pstdio.dev");
};

const getPreview = async (workspaceId: string) => {
  if (typeof workspaceId !== "string" || !/^[a-f0-9-]{36}$/.test(workspaceId))
    throw new Error("Provide a Cloud preview workspace ID.");
  const result = await Bun.$`pst pstdio.cloud-control preview open --workspace-id ${workspaceId}`.quiet().nothrow();
  const preview = result.exitCode === 0 ? readPreview(result.json()) : undefined;
  if (!preview || preview.workspaceId !== workspaceId || Date.parse(preview.expiresAt) <= Date.now())
    throw new Error("No live Cloud preview. Verify the workspace or publish screenshots without previewWorkspaceId.");
  return preview;
};

const handoff = async (input: string) => {
  const storage = await projectStorage();
  const data: Handoff | Renewal = await Bun.file(input).json();
  const files = new Map<string, string>();
  const images: Entry["images"] = [];
  if (!("fingerprint" in data)) {
    for (const { path, label } of data.images) {
      const bytes = Buffer.from(await Bun.file(resolve(dirname(input), path)).arrayBuffer());
      const png = bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
      if (!png && bytes.subarray(0, 3).toString("hex") !== "ffd8ff") throw new Error("Use a PNG or JPEG screenshot.");
      const value = `data:image/${png ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
      const hash = digest(value);
      files.set(hash, value);
      images.push({ hash, label });
    }
  }
  const session = process.env.PSTDIO_SESSION_ID;
  const preview = data.previewWorkspaceId ? await getPreview(data.previewWorkspaceId) : undefined;
  await publish(
    storage,
    files,
    (current) => {
      const rows: Entry[] = current.map(({ fingerprint, ...entry }) => entry);
      const index = current.findIndex((entry) => entry.pr === data.pr);
      if ("fingerprint" in data) {
        if (current[index]?.fingerprint !== data.fingerprint)
          throw new Error("The review changed. Check the latest screenshots before updating its preview.");
        rows[index] = { ...rows[index]!, preview, session: session ?? rows[index]!.session };
      } else {
        const { pr, title, source, description } = data;
        const entry = { pr, title, source, description, images, preview, session: session ?? rows[index]?.session };
        if (index === -1) rows.push(entry);
        else rows[index] = entry;
      }
      return rows;
    },
    "fingerprint" in data ? undefined : data.changes,
  );
  console.log(`Updated PR #${data.pr}. ${preview ? `Preview expires ${preview.expiresAt}.` : "Screenshots only."}`);
};

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) throw new Error("Pass the path to the review JSON file. See Visual reviews in the Dev README.");
  await handoff(path);
}
