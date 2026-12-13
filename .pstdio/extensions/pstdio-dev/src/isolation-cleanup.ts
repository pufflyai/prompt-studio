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

export type PreviewDockerTarget = Awaited<ReturnType<typeof getPreviewDockerTarget>>;

const dockerResources = [
  { kind: "container", all: ["--all"], names: "{{.Names}}", remove: ["--force"] },
  { kind: "volume", all: [], names: "{{.Name}}", remove: [] },
  { kind: "network", all: [], names: "{{.Name}}", remove: [] },
] as const;

const previewLabel = (stackName: string) => `label=com.docker.compose.project=${stackName}`;
const previewImage = (stackName: string) => `${stackName}-prompt-studio:latest`;

const outputLines = (stdout: string) =>
  stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export const inspectPreviewStack = async (runner: DockerRunner, stackName: string, target: PreviewDockerTarget) => {
  const docker = await requirePreviewDocker(runner, target.dockerContext, target.dockerDaemonId);
  const components = await Promise.all(
    dockerResources.map(async ({ kind, all, names }) => {
      const { stdout } = await docker([kind, "ls", ...all, "--filter", previewLabel(stackName), "--format", names]);
      return outputLines(stdout).map((name) => ({ kind, name }));
    }),
  );
  const image = previewImage(stackName);
  const { stdout } = await docker(["image", "ls", "--quiet", "--filter", `reference=${image}`]);
  return [
    ...components.flat(),
    ...(stdout.trim() ? [{ kind: "image" as const, name: image }] : []),
    ...((await builderNames(docker)).includes(stackName) ? [{ kind: "builder" as const, name: stackName }] : []),
  ];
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
  for (const { kind, all, remove } of dockerResources) {
    const { stdout } = await docker([kind, "ls", "--quiet", ...all, "--filter", previewLabel(stackName)]);
    const owned = outputLines(stdout);
    if (owned.length) await docker([kind, "rm", ...remove, ...owned]);
  }
  const image = previewImage(stackName);
  const { stdout } = await docker(["image", "ls", "--quiet", "--filter", `reference=${image}`]);
  if (stdout.trim()) await docker(["image", "rm", image]);
  if (context && (await builderNames(docker)).includes(stackName)) await docker(["buildx", "rm", "--force", stackName]);
};
