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

const previewBuilder = async (docker: ReturnType<typeof previewDocker>, name: string, context: string) => {
  const result = await docker(["buildx", "inspect", name]).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes(`no builder "${name}" found`)) return;
    throw error;
  });
  if (!result) return "absent";
  const { stdout } = result;
  const endpoints = [...stdout.matchAll(/^\s*Endpoint:\s+(\S+)/gm)].map(([, endpoint]) => endpoint);
  if (!/^\s*Driver:\s+docker-container\s*$/m.test(stdout) || endpoints.length !== 1) return "other";
  if (endpoints[0] === context) return "owned";
  const host = await docker(["context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"]);
  return endpoints[0] === host.stdout.trim() ? "owned" : "other";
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
const danglingPreviewImages = (stackName: string) => ["--filter", previewLabel(stackName), "--filter", "dangling=true"];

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
  const [{ stdout: tagged }, { stdout: dangling }] = await Promise.all([
    docker(["image", "ls", "--quiet", "--filter", `reference=${image}`]),
    docker(["image", "ls", "--quiet", "--no-trunc", ...danglingPreviewImages(stackName)]),
  ]);
  return [
    ...components.flat(),
    ...(tagged.trim() ? [{ kind: "image" as const, name: image }] : []),
    ...outputLines(dangling).map((name) => ({ kind: "image" as const, name })),
    ...((await previewBuilder(docker, stackName, target.dockerContext)) === "owned"
      ? [{ kind: "builder" as const, name: stackName }]
      : []),
  ];
};

export const ensurePreviewBuilder = async (
  runner: DockerRunner,
  stackName: string,
  target: Awaited<ReturnType<typeof getPreviewDockerTarget>>,
) => {
  const docker = await requirePreviewDocker(runner, target.dockerContext, target.dockerDaemonId);
  const builder = await previewBuilder(docker, stackName, target.dockerContext);
  if (builder === "other") throw new Error("This preview's builder name is already in use on another Docker endpoint.");
  if (builder === "absent")
    await docker(["buildx", "create", "--name", stackName, "--driver", "docker-container", target.dockerContext]);
};

const readyMarker = "/tmp/pstdio-isolated-ready";
const legacyProjectProbe = [
  "bun",
  "--eval",
  `try {
     const response = await fetch("http://127.0.0.1:19841/v1/projects", {
       headers: { authorization: "Bearer " + process.env.PSTDIO_ISOLATED_API_TOKEN },
       signal: AbortSignal.timeout(2_000),
     });
     if (response.ok && (await response.json()).length) console.log("ready");
   } catch {}`,
];

export const openExistingPreview = async (
  runner: DockerRunner,
  stackName: string,
  target: PreviewDockerTarget,
  signal: AbortSignal,
) => {
  const docker = await requirePreviewDocker(runner, target.dockerContext, target.dockerDaemonId);
  const { stdout } = await docker([
    "container",
    "ls",
    "--all",
    "--quiet",
    "--filter",
    previewLabel(stackName),
    "--filter",
    "label=com.docker.compose.service=prompt-studio",
  ]);
  const [container, ...others] = outputLines(stdout);
  if (others.length) throw new Error("Multiple containers are registered for this preview's dashboard.");
  if (!container) return;
  await docker(["container", "start", container]);
  const ports = await docker(["container", "port", container, "5173/tcp"]);
  const port = outputLines(ports.stdout)[0]?.match(/:(\d+)$/)?.[1];
  if (!port) throw new Error("The existing preview did not publish a dashboard port.");
  const url = `http://127.0.0.1:${port}/`;
  const { stdout: startup } = await docker(["container", "inspect", "--format", "{{json .Config.Cmd}}", container]);
  const probe = startup.includes(readyMarker)
    ? ["sh", "-c", `if test -s ${readyMarker}; then printf ready; fi`]
    : legacyProjectProbe;
  // Match a cold start: continue while the container is running and the invocation is active.
  while (!signal.aborted) {
    const readiness = await docker(["container", "exec", container, ...probe]).catch(() => undefined);
    if (readiness?.stdout.trim() === "ready") {
      const response = await fetch(url, {
        method: "HEAD",
        signal: AbortSignal.any([signal, AbortSignal.timeout(1_000)]),
      }).catch(() => undefined);
      if (response?.ok) return url;
    }
    const { stdout: status } = await docker(["container", "inspect", "--format", "{{.State.Status}}", container]);
    if (status.trim() !== "running") throw new Error("The existing preview stopped before its dashboard was ready.");
    await Bun.sleep(1_000);
  }
  signal.throwIfAborted();
};

const releaseBuilderState = async (docker: ReturnType<typeof previewDocker>, stackName: string) => {
  // Buildx can remove its registry entry before the daemon removes the single node and cache volume.
  const node = `buildx_buildkit_${stackName}0`;
  const { stdout: containers } = await docker(["container", "ls", "--all", "--quiet", "--filter", `name=^/${node}$`]);
  const containerIds = outputLines(containers);
  if (containerIds.length) await docker(["container", "rm", "--force", ...containerIds]);
  const { stdout: volumes } = await docker(["volume", "ls", "--quiet", "--filter", `name=^${node}_state$`]);
  const volumeNames = outputLines(volumes);
  if (volumeNames.length) await docker(["volume", "rm", ...volumeNames]);
};

const releaseOrphanedPreviewVolumes = async (
  docker: ReturnType<typeof previewDocker>,
  stackName: string,
  registeredVolumes: readonly string[],
) => {
  if (!registeredVolumes.length) return;
  const { stdout } = await docker(["volume", "ls", "--quiet", "--filter", `name=^${stackName}_`]);
  for (const volume of outputLines(stdout).filter((name) => registeredVolumes.includes(name))) {
    const labels = await docker(["volume", "inspect", "--format", "{{json .Labels}}", volume]);
    const owner = JSON.parse(labels.stdout) as Record<string, string> | null;
    // A daemon interruption during removal can leave the private directory after its labels are gone.
    if (!owner || Object.keys(owner).length === 0) await docker(["volume", "rm", volume]);
  }
};

export const releasePreviewStack = async (
  runner: DockerRunner,
  stackName: string,
  context?: string,
  expectedDaemonId?: string,
  ownsBuilder = false,
  registeredVolumes: readonly string[] = [],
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
  // Docker evaluates ownership and dangling state together, preserving other tags and images in use.
  await docker(["image", "prune", "--force", ...danglingPreviewImages(stackName)]);
  if (!context) return;
  const builder = await previewBuilder(docker, stackName, context);
  if (builder === "owned") await docker(["buildx", "rm", "--force", stackName]);
  if (builder === "owned" || (builder === "absent" && ownsBuilder)) await releaseBuilderState(docker, stackName);
  await releaseOrphanedPreviewVolumes(docker, stackName, registeredVolumes);
};
