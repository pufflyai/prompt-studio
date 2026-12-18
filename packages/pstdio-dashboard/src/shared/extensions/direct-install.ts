import type { GitHubInspection, InstallTarget } from "pst-api-contracts";
import { usesShortManifest } from "pst-api-contracts/extension-host";
import { z } from "zod";
import { getApiClient } from "@/lib/api";
import { readDroppedFolder } from "./read-dropped-folder";

export type Candidate = GitHubInspection["candidates"][number];
type HostFolder = { kind: "host-folder"; path: string; link: boolean };
type GitHub = { kind: "github"; url: string; commit: string; candidate: Candidate };
export type DirectSource = HostFolder | GitHub | { kind: "drop"; directory: FileSystemDirectoryEntry };
export interface DirectReview {
  target: InstallTarget;
  source: HostFolder | GitHub | { kind: "upload"; name: string; files: File[] };
}

const segment = z.string().regex(/^[a-z][a-z0-9-]*$/);
// Inspect only the destination here. The host checks the full metadata before installing.
export const folderManifest = z.preprocess(
  (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const raw = value as Record<string, unknown>;
    if (!usesShortManifest(raw) || raw.pst === undefined) return raw;
    const scope = (block: unknown) => (block as { scope?: unknown } | null)?.scope;
    if (raw.pstdio !== undefined && scope(raw.pstdio) !== scope(raw.pst)) return undefined;
    return { ...raw, pstdio: raw.pst };
  },
  z.object({
    publisher: segment,
    name: segment,
    version: z.string().min(1),
    displayName: z.string().optional(),
    pstdio: z.object({ scope: z.enum(["user", "repo"]).optional() }).optional(),
    extensionPack: z.array(z.string()).optional(),
  }),
);

const githubSource = ({ url, commit, candidate }: GitHub) => ({ url, commit, path: candidate.path });

export const inspectSource = async (projectId: string, source: DirectSource, signal: AbortSignal) => {
  const client = getApiClient().extensions;
  if (source.kind === "host-folder") {
    const target = await client.inspectInstallTarget(projectId, { hostFolder: source.path }, { signal });
    return { source, target };
  }
  if (source.kind === "github") {
    const { id, scope, displayName, version, extensionPack } = source.candidate;
    const target = await client.inspectInstallTarget(
      projectId,
      { id, scope, installName: id, github: githubSource(source) },
      { signal },
    );
    return { source, target: { ...target, displayName, version, extensionPack } };
  }

  // Keep the reviewed file references for approval. Retry must collect a fresh set after edits.
  const folder = await readDroppedFolder(source.directory);
  const file = folder.files.find((entry) => entry.name === "package.json");
  if (!file || file.size > 4 * 1024 * 1024)
    throw new Error("Choose an extension folder with a package.json up to 4 MB.");
  const manifest = folderManifest.safeParse(
    await file
      .text()
      .then((text) => JSON.parse(text))
      .catch(() => undefined),
  );
  if (!manifest.success)
    throw new Error(`Check ${manifest.error.issues[0]?.path.join(".") || "the JSON"} in package.json and retry.`);
  const { publisher, name, pstdio, displayName, version, extensionPack } = manifest.data;
  signal.throwIfAborted();
  const target = await client.inspectInstallTarget(
    projectId,
    { id: `${publisher}.${name}`, scope: pstdio?.scope ?? "user", installName: folder.name },
    { signal },
  );
  return {
    source: { kind: "upload" as const, ...folder },
    target: { ...target, displayName: displayName ?? name, version, extensionPack },
  };
};

export const approvedInstall = ({ source, target }: DirectReview) => {
  const { installName, id, scope, existing } = target;
  const replacement = existing ? { force: true, expectedTarget: existing.expectedTarget } : {};
  if (source.kind === "github") {
    return {
      installName,
      ...replacement,
      source: {
        kind: "github" as const,
        ...githubSource(source),
        expectedId: source.candidate.id,
        trustSource: true as const,
      },
    };
  }
  if (source.kind === "host-folder")
    return {
      source,
      installName,
      expectedId: id,
      expectedScope: scope,
      expectedSource: target.expectedSource,
      ...replacement,
    };
  const upload = new FormData();
  upload.append("kind", "upload");
  upload.append("folderName", source.name);
  upload.append("installName", installName);
  upload.append("expectedId", id);
  upload.append("expectedScope", scope);
  if (existing) {
    upload.append("force", "true");
    upload.append("expectedTarget", existing.expectedTarget);
  }
  for (const file of source.files) upload.append("files", file, file.name);
  return { upload };
};
