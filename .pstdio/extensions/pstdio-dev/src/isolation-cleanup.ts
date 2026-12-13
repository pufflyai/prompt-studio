import type { ExtensionProcessApi } from "@pstdio/sdk/extensions";

export const releasePreviewStack = async (runner: Pick<ExtensionProcessApi, "runOrThrow">, stackName: string) => {
  // Compose labels survive edits to the checkout or changes to its branch.
  const owner = `label=com.docker.compose.project=${stackName}`;
  for (const [kind, options] of [
    ["container", ["--force"]],
    ["volume", []],
    ["network", []],
  ] as const) {
    const listing = kind === "container" ? ["--all"] : [];
    const { stdout } = await runner.runOrThrow({
      command: ["docker", kind, "ls", "--quiet", ...listing, "--filter", owner],
    });
    const owned = stdout.trim().split(/\s+/).filter(Boolean);
    if (owned.length) await runner.runOrThrow({ command: ["docker", kind, "rm", ...options, ...owned] });
  }
  const image = `${stackName}-prompt-studio:latest`;
  const { stdout } = await runner.runOrThrow({
    command: ["docker", "image", "ls", "--quiet", "--filter", `reference=${image}`],
  });
  if (stdout.trim()) await runner.runOrThrow({ command: ["docker", "image", "rm", image] });
};
