import { statSync } from "node:fs";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "../../..");
const manifest = process.env.PSTDIO_LOCAL_REVIEW_COMPOSE_MANIFEST;
const project = `manager-authority-${crypto.randomUUID()}`;
// The payments service runs its tests here too, against the same kind of database.
const service = relative(root, process.cwd());
const isManager = service === "services/account-manager";
const requested = process.argv.slice(2);
const priorities = (process.env.TEST_PRIORITIES ?? "P0,P1,P2").split(",");
const folders = isManager ? ["src", "scripts"] : ["src"];
const entries = (requested.length ? requested : folders)
  .flatMap((path) => {
    if (statSync(path).isFile()) return [path];
    return Array.from(new Bun.Glob("**/*.{test,integration}.ts").scanSync({ cwd: path })).map((file) =>
      join(path, file),
    );
  })
  .filter((file) => {
    const priority = file.match(/\.p([0-3])\.(?:test|integration)\.ts$/)?.[1];
    return priority && priorities.includes(`P${priority}`);
  })
  .sort();
if (!entries.length) throw new Error("No account authority contracts selected");
const withObjects = entries.some((file) => /(?:team-managed-extensions|managed-package-objects)\./.test(file));
if (entries.some((file) => basename(file) === "native-devices.p1.integration.ts")) {
  // The native child imports built SDK exports from the read-only checkout mounted below.
  await Bun.$`bun run --cwd ${resolve(root, "packages/sdk")} build:js`;
}
const directory = await mkdtemp(join(tmpdir(), "manager-authority-"));
const file = join(directory, "compose.json");
const compose = async (...args: string[]) => {
  const child = Bun.spawn(["docker", "compose", "-f", file, "-p", project, ...args], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const status = await child.exited;
  if (status !== 0) throw new Error(`Isolated manager command failed (${status})`);
};
const config = {
  services: {
    ...(withObjects
      ? {
          objects: {
            image: "rustfs/rustfs:1.0.1",
            environment: {
              RUSTFS_ACCESS_KEY: "manager_fixture",
              RUSTFS_SECRET_KEY: "manager_fixture_secret_only",
              RUSTFS_CONSOLE_ENABLE: "false",
            },
            command: ["/data"],
            healthcheck: {
              test: ["CMD", "curl", "--fail", "http://127.0.0.1:9000/health"],
              interval: "1s",
              timeout: "3s",
              retries: 30,
            },
          },
        }
      : {}),
    database: {
      image: "postgres:16-alpine",
      environment: {
        POSTGRES_DB: "authority_admin",
        POSTGRES_USER: "fixture_admin",
        POSTGRES_PASSWORD: "fixture-admin-only",
      },
      healthcheck: {
        // Initialization accepts Unix-socket connections before the final TCP listener is ready.
        test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U fixture_admin -d authority_admin"],
        interval: "1s",
        timeout: "1s",
        retries: 20,
      },
    },
    tester: {
      image: "oven/bun:1.4.4",
      working_dir: `/repo/${service}`,
      volumes: [`${root}:/repo:ro`],
      environment: {
        MANAGER_TEST_ADMIN_URL: "postgres://fixture_admin:fixture-admin-only@database:5432/authority_admin",
        ...(withObjects ? { MANAGER_TEST_S3_ENDPOINT: "http://objects:9000" } : {}),
        NO_PROXY: "database,objects,127.0.0.1,localhost",
        no_proxy: "database,objects,127.0.0.1,localhost",
      },
      command: [
        "bun",
        "test",
        ...entries.map((file) => `./${file}`),
        ...(process.env.CI_PRIORITY === "P1" ? ["--bail=1"] : []),
      ],
      depends_on: {
        database: { condition: "service_healthy" },
        ...(withObjects ? { objects: { condition: "service_healthy" } } : {}),
      },
    },
    smoke: {
      build: { context: root, dockerfile: "services/account-manager/Dockerfile.smoke" },
      environment: {
        MANAGER_TEST_ADMIN_URL: "postgres://fixture_admin:fixture-admin-only@database:5432/authority_admin",
      },
      depends_on: { database: { condition: "service_healthy" } },
    },
  },
  networks: {
    default: {
      internal: true,
      ...(process.env.MANAGER_TEST_SUBNET ? { ipam: { config: [{ subnet: process.env.MANAGER_TEST_SUBNET }] } } : {}),
    },
  },
};
console.log(`Isolated manager stack: ${project}`);
try {
  await writeFile(file, JSON.stringify(config));
  if (manifest) await appendFile(manifest, `${JSON.stringify({ project, file })}\n`);
  await compose("up", "-d", "database", ...(withObjects ? ["objects"] : []));
  await compose("run", "--rm", "tester");
  if (isManager) {
    await compose("build", "smoke");
    await compose("run", "--rm", "smoke");
    await compose("run", "--rm", "smoke", "bun", "test", "telemetry.test.js");
  }
} finally {
  try {
    await compose("down", "--volumes", "--remove-orphans");
  } finally {
    if (!manifest) await rm(directory, { recursive: true, force: true });
  }
}
