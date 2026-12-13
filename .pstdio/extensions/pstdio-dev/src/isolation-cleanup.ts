import { tmpdir } from "node:os";
import type { ExtensionProcessApi } from "@pstdio/sdk/extensions";

const previewOperations = new Map<string, Promise<unknown>>();

export const runPreviewOperation = <T>(workspaceId: string, run: () => Promise<T>) => {
  const prior = previewOperations.get(workspaceId) ?? Promise.resolve();
  const operation = prior.catch(() => undefined).then(run);
  previewOperations.set(workspaceId, operation);
  return operation.finally(() => {
    if (previewOperations.get(workspaceId) === operation) previewOperations.delete(workspaceId);
  });
};

export const releasePreviewStack = async (runner: Pick<ExtensionProcessApi, "runOrThrow">, stackName: string) => {
  // Compose labels survive edits to the checkout or changes to its branch.
  const cwd = tmpdir();
  const owner = `label=com.docker.compose.project=${stackName}`;
  for (const [kind, options] of [
    ["container", ["--force"]],
    ["volume", []],
    ["network", []],
  ] as const) {
    const listing = kind === "container" ? ["--all"] : [];
    const { stdout } = await runner.runOrThrow({
      command: ["docker", kind, "ls", "--quiet", ...listing, "--filter", owner],
      cwd,
    });
    const owned = stdout.trim().split(/\s+/).filter(Boolean);
    if (owned.length) await runner.runOrThrow({ command: ["docker", kind, "rm", ...options, ...owned], cwd });
  }
  const image = `${stackName}-prompt-studio:latest`;
  const { stdout } = await runner.runOrThrow({
    command: ["docker", "image", "ls", "--quiet", "--filter", `reference=${image}`],
    cwd,
  });
  if (stdout.trim()) await runner.runOrThrow({ command: ["docker", "image", "rm", image], cwd });
};
