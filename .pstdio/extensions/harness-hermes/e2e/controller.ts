import { join } from "node:path";
import { hermesTemplate } from "../cloud/template";
import { pcRoot } from "./setup";

/** Run the pinned upstream PocketCoder Docker controller with its own database and temporary principal. */
export async function startController(root: string, modelPort: number) {
  const { loadConfig } = await import(join(pcRoot, "packages/server/src/config/config.ts"));
  const { startPocketCoderServer } = await import(join(pcRoot, "packages/server/src/lifecycle/lifecycle.ts"));
  const { bootstrapExampleOwner, issueExampleAccess } = await import(join(pcRoot, "examples/e2e/administration.ts"));

  const { localInputEnvironment } = await import(join(pcRoot, "examples/local/input-environment.ts"));
  const { startLeaseGateway } = await import(join(pcRoot, "examples/local/lease-gateway.ts"));
  const lease = await startLeaseGateway({ upstreamUrl: `http://127.0.0.1:${modelPort}` });
  const caPath = join(root, "issuer-ca.pem");
  await Bun.write(caPath, lease.ca);
  const pepper = crypto.randomUUID(),
    dataDir = join(root, "pc");
  const key = await bootstrapExampleOwner(dataDir, pepper, new Date(Date.now() + 3600000));
  const tag = "pstdio-hermes-e2e";
  const imageId = (
    await new Response(Bun.spawn(["docker", "image", "inspect", "--format", "{{.Id}}", tag]).stdout).text()
  ).trim();
  const descriptor = await new Response(
    Bun.spawn(["docker", "run", "--rm", "--entrypoint", "cat", tag, "/opt/pocketcoder/workload.json"]).stdout,
  ).json();
  const manifest = hermesTemplate({
    image: `${tag}@${imageId}`,
    runtimeDigest: descriptor.runtime.digest,
    version: "1.0.0",
    modelUrl: `http://host.docker.internal:${lease.port}/v1`,
    model: "cloud-e2e",
    credentialPolicy: "hermes-model",
  });
  // The model fixture is the only allowed destination. Its Docker bridge address is private.
  Object.assign(manifest.spec.network.allow[0]!, { allowPrivate: true });
  const { EGRESS_IMAGE } = await import(join(pcRoot, "packages/server/src/testing/managed-pi-fixture.ts"));
  const server = await startPocketCoderServer(
    loadConfig({
      POCKETCODER_ISSUER_CA_FILE: caPath,
      POCKETCODER_EGRESS_IMAGE: EGRESS_IMAGE,
      POCKETCODER_HTTP: "127.0.0.1:19844",
      POCKETCODER_AGENT_HTTP: "0.0.0.0:19845",
      POCKETCODER_WORKSPACE_SERVER_URL: "http://host.docker.internal:19845",
      ...localInputEnvironment(root, manifest.spec.limits),
      POCKETCODER_DIR: dataDir,
      POCKETCODER_AUTH_PEPPER: pepper,
      POCKETCODER_SECRET_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"),
    }),
  );
  try {
    const issued = await fetch(`${server.url}/v1/secrets/hermes-model`, {
      method: "PUT",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ type: "runtime-issuer", value: lease.config }),
    });
    if (!issued.ok) throw new Error(`Cannot configure the model issuer: ${issued.status}`);
    const response = await fetch(`${server.url}/v1/templates`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ manifest }),
    });
    if (!response.ok) throw new Error(`Publish test template: ${await response.text()}`);
    const access = await issueExampleAccess(server.url, key, {
      name: "hermes-e2e",
      templates: ["pstdio-hermes"],
      scopes: ["templates:read", "workspaces:create", "workspaces:read", "workspaces:cancel", "services:relay"],
      expiresAt: new Date(Date.now() + 1800000),
    });
    return {
      key: access,
      url: server.url as string,
      close: async () => {
        await server.stop();
        await lease.close();
      },
    };
  } catch (error) {
    await server.stop();
    await lease.close();
    throw error;
  }
}
