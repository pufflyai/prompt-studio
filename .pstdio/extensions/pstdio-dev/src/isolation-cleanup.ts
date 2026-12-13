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

type DockerRunner = Pick<ExtensionProcessApi, "runOrThrow">;
const previewDocker = (runner: DockerRunner, context?: string) => {
  const cwd = tmpdir();
  const prefix = context ? ["docker", "--context", context] : ["docker"];
  return (args: string[]) => runner.runOrThrow({ command: [...prefix, ...args], cwd });
};

const builderNames = async (docker: ReturnType<typeof previewDocker>) => {
  const { stdout } = await docker(["buildx", "ls", "--format", "{{.Name}}"]);
  return stdout.trim().split(/\s+/).filter(Boolean);
};

const daemonId = async (docker: ReturnType<typeof previewDocker>) =>
  (await docker(["info", "--format", "{{.ID}}"])).stdout.trim();

export const getPreviewDockerTarget = async (runner: DockerRunner) => {
  const { stdout } = await previewDocker(runner)(["context", "show"]);
  const dockerContext = stdout.trim();
  if (!dockerContext) throw new Error("Docker did not report an active context.");
  const dockerDaemonId = await daemonId(previewDocker(runner, dockerContext));
  if (!dockerDaemonId) throw new Error("Docker did not report a daemon identity.");
  return { dockerContext, dockerDaemonId };
};

const requirePreviewDocker = async (runner: DockerRunner, context?: string, expectedDaemonId?: string) => {
  const docker = previewDocker(runner, context);
  if (expectedDaemonId && (await daemonId(docker)) !== expectedDaemonId)
    throw new Error(`Docker context "${context}" no longer points to the preview's daemon.`);
  return docker;
};

export const ensurePreviewBuilder = async (
  runner: DockerRunner,
  stackName: string,
  target: Awaited<ReturnType<typeof getPreviewDockerTarget>>,
) => {
  const docker = await requirePreviewDocker(runner, target.dockerContext, target.dockerDaemonId);
  if (!(await builderNames(docker)).includes(stackName))
    await docker([
      "buildx",
      "create",
      "--name",
      stackName,
      "--driver",
      "docker-container",
      "--driver-opt",
      "default-load=true",
    ]);
};

export const releasePreviewStack = async (
  runner: DockerRunner,
  stackName: string,
  context?: string,
  expectedDaemonId?: string,
) => {
  // Compose labels survive edits to the checkout or changes to its branch.
  const docker = await requirePreviewDocker(runner, context, expectedDaemonId);
  const owner = `label=com.docker.compose.project=${stackName}`;
  for (const [kind, options] of [
    ["container", ["--force"]],
    ["volume", []],
    ["network", []],
  ] as const) {
    const listing = kind === "container" ? ["--all"] : [];
    const { stdout } = await docker([kind, "ls", "--quiet", ...listing, "--filter", owner]);
    const owned = stdout.trim().split(/\s+/).filter(Boolean);
    if (owned.length) await docker([kind, "rm", ...options, ...owned]);
  }
  const image = `${stackName}-prompt-studio:latest`;
  const { stdout } = await docker(["image", "ls", "--quiet", "--filter", `reference=${image}`]);
  if (stdout.trim()) await docker(["image", "rm", image]);
  if (context && (await builderNames(docker)).includes(stackName)) await docker(["buildx", "rm", "--force", stackName]);
};
