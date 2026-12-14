import { spawnSync } from "node:child_process";

export const buildManagedPreview = ({
  cwd,
  compose,
  projectName,
  service,
  env,
}: {
  cwd: string;
  compose: string[];
  projectName: string;
  service: string;
  env: NodeJS.ProcessEnv;
}) => {
  const builder = process.env.PSTDIO_ISOLATED_BUILDER;
  if (!builder) return false;
  const expected = process.env.PSTDIO_ISOLATED_DOCKER_DAEMON;
  const daemon = spawnSync("docker", ["info", "--format", "{{.ID}}"], { cwd, encoding: "utf8" });
  if (!expected || daemon.status !== 0 || daemon.stdout.trim() !== expected)
    throw new Error("Docker no longer points to the managed preview's daemon.");
  // Compose resolves relative build paths against the Compose file, while Bake uses its current directory.
  const config = spawnSync("docker", ["compose", ...compose, "-p", projectName, "config", "--format", "json"], {
    cwd,
    env,
    encoding: "utf8",
  });
  if (config.status !== 0)
    throw new Error(`Could not resolve the preview build configuration: ${config.stderr.trim()}`);
  const { services } = JSON.parse(config.stdout) as {
    services: Record<string, { build?: { labels?: Record<string, string> } }>;
  };
  const configBuild = services[service]?.build;
  if (!configBuild) throw new Error(`There is no build configuration for ${service}.`);
  const build = { ...configBuild, labels: { ...configBuild.labels, "com.docker.compose.project": projectName } };
  const image = `${projectName}-${service}:latest`;
  const help = spawnSync("docker", ["buildx", "bake", "--help"], { cwd, env, encoding: "utf8" });
  const ca = env.PSTDIO_ISOLATED_CA_DIR;
  const allow = ca && help.stdout?.includes("--allow") ? [`--allow=fs.read=${ca}`] : [];
  const result = spawnSync(
    "docker",
    ["buildx", "bake", ...allow, "--file", "-", "--builder", builder, "--load", service],
    {
      cwd,
      env,
      input: JSON.stringify({ services: { [service]: { image, build } } }),
      stdio: ["pipe", "inherit", "inherit"],
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
  return true;
};
