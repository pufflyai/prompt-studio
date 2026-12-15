import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInstances } from "./instances";

export async function localMachineFixture(fetch: (request: Request) => Response | Promise<Response>) {
  const root = await mkdtemp(join(tmpdir(), "cloud-control-machine-"));
  let server: ReturnType<typeof Bun.serve> | undefined;
  const close = async () => {
    try {
      await server?.stop(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  };
  try {
    server = Bun.serve({ port: 0, fetch });
    const instanceId = randomUUID();
    const machineId = randomUUID();
    const directory = join(root, instanceId);
    await mkdir(directory);
    await Bun.write(join(directory, "instance.json"), JSON.stringify({ id: instanceId, url: server.url.toString() }));
    await Bun.write(
      join(directory, "owner.json"),
      JSON.stringify({ token: "host-fixture", expiresAt: new Date(Date.now() + 60000).toISOString() }),
    );
    return { root, ref: { instanceId, machineId, instances: createInstances(root) }, close };
  } catch (error) {
    await close();
    throw error;
  }
}
