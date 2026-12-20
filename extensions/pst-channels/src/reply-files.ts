import { isUtf8 } from "node:buffer";
import type { CommandContext } from "@pstdio/sdk/extensions";
import type { ReplyFile } from "./contracts";

const refused = () => new Error("Choose Slack files in the active workspace.");

function supported(name: string, bytes: Uint8Array) {
  const header = Buffer.from(bytes.subarray(0, 12)).toString("hex");
  switch (name.toLowerCase().split(".").at(-1)) {
    case "png":
      return header.startsWith("89504e470d0a1a0a");
    case "jpeg":
    case "jpg":
      return header.startsWith("ffd8ff");
    case "gif":
      return header.startsWith("474946383761") || header.startsWith("474946383961");
    case "webp":
      return header.startsWith("52494646") && header.endsWith("57454250");
    case "pdf":
      return header.startsWith("255044462d");
    case "txt":
    case "md":
    case "csv":
    case "json":
      return !bytes.includes(0) && isUtf8(bytes);
    default:
      return false;
  }
}

export const snapshotFiles = async (ctx: CommandContext, teamId: string, paths: string[]) => {
  if (teamId.startsWith("@") || !ctx.workspaceFiles) throw refused();
  if (!Array.isArray(paths) || !paths.length || paths.length > 10) throw new Error("Choose 1 to 10 workspace files.");
  const files: ReplyFile[] = [];
  let remaining = 10 * 1024 * 1024;
  for (const path of paths) {
    if (
      typeof path !== "string" ||
      /[\\:\p{C}]/u.test(path) ||
      path.split("/").some((part) => !part || part === ".." || part === ".")
    )
      throw new Error("Use workspace-relative file paths.");
    const name = path.split("/").at(-1)!;
    if (name.length > 120 || !name.trim()) throw new Error("Use file names up to 120 characters.");
    await checkSize(ctx, path, remaining);
    const bytes = await ctx.workspaceFiles.readBytes(path);
    remaining -= bytes.byteLength;
    if (!bytes.byteLength || remaining < 0) throw new Error("Choose nonempty files up to 10 MiB combined.");
    if (!name.includes(".") || !supported(name, bytes))
      throw new Error(
        "Choose PNG, JPEG, GIF, WebP, PDF or UTF-8 TXT, MD, CSV or JSON files matching their extensions.",
      );
    files.push({ name, data: Buffer.from(bytes).toString("base64") });
  }
  return files;
};

// Check metadata before allocating and the actual bytes after reading in case the file changed.
const checkSize = async (ctx: CommandContext, path: string, remaining: number) => {
  if (!ctx.workspaceId) throw refused();
  const parent = path.split("/").slice(0, -1).join("/");
  // A sibling may prevent directory listing even though the requested file is readable.
  const page = await ctx.workspaces.listFiles(ctx.workspaceId, { path: parent }).catch(() => undefined);
  let size = page?.entries.find((entry) => entry.path === path && entry.type === "file")?.size;
  if (size === undefined && (!page || page.truncated)) {
    // The host bounds this literal lookup to 1 MiB. A mount glob would also walk unrelated directories.
    try {
      size = (await ctx.workspaces.readFile(ctx.workspaceId, path)).size;
    } catch (error) {
      // The host checks the literal path and size before trying to decode a PDF as text.
      // Only a decoding failure proves the binary file passed that bounded read.
      if (
        /\.pdf$/i.test(path) &&
        error instanceof Error &&
        error.message === `Workspace file is not supported text: ${path}`
      )
        return;
      throw error;
    }
  }
  if (!size || size > remaining) throw new Error("Choose available, nonempty workspace files up to 10 MiB combined.");
};
