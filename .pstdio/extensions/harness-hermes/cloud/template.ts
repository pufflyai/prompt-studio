/** Render the immutable manifest from the published image and its measured runtime digest. */
export function hermesTemplate(input: {
  image: string;
  runtimeDigest: string;
  version: string;
  modelUrl: string;
  model: string;
  credentialPolicy?: string;
}) {
  const endpoint = new URL(input.modelUrl);
  const credentials = input.credentialPolicy
    ? {
        model: {
          policyRef: input.credentialPolicy,
          policyVersion: "1",
          binding: "fixed-scope",
          delivery: "workspace-expiring-file",
          maxLeaseSeconds: 3600,
        },
      }
    : {};
  return {
    apiVersion: "pocketcoder.dev/v1",
    kind: "Template",
    metadata: { name: "pstdio-hermes" },
    spec: {
      version: input.version,
      image: input.image,
      runtime: { protocol: "pocketcoder.workload/v1", digest: input.runtimeDigest },
      profile: "service",
      adapters: {},
      operations: {},
      previews: {},
      credentialSlots: credentials,
      services: {
        hermes: {
          baseUrl: "http://127.0.0.1:8643",
          healthPath: "/health",
          required: true,
          process: {
            command: ["/usr/local/bin/bun", "/opt/pstdio-hermes/service.ts"],
            env: {
              HOME: "/workspace",
              HERMES_HOME: "/workspace/hermes",
              HERMES_MODEL_URL: endpoint.href,
              HERMES_MODEL: input.model,
              ...(input.credentialPolicy ? { HERMES_MODEL_KEY_FILE: "credentialSlot:model" } : {}),
            },
          },
          routes: [
            { method: "GET", path: "/models" },
            { method: "POST", path: "/runs" },
            { method: "POST", path: "/events", responseMode: "stream", deadlineSeconds: 300 },
            { method: "POST", path: "/stop" },
          ],
        },
      },
      resources: { cpu: "2", memory: "2Gi" },
      network: {
        mode: "restricted",
        allow: [
          { domain: endpoint.hostname, ports: [Number(endpoint.port || (endpoint.protocol === "https:" ? 443 : 80))] },
        ],
      },
      security: { uid: 10001, gid: 10001, readOnlyRoot: true, writableMemoryPaths: ["/tmp", "/workspace"] },
      limits: {
        deadlineSeconds: 86400,
        finalizationSeconds: 30,
        inputFileBytes: 65536,
        stagedInputBytes: 65536,
        inputFiles: 1,
        inFlightTransfers: 1,
        exportBytes: 65536,
        exportFiles: 1,
        exportRetentionSeconds: 60,
        unreferencedInputRetentionSeconds: 60,
      },
      lifecycle: { timeouts: { start: "5m", idle: "8h", maxAge: "24h", terminateGrace: "15s" } },
    },
  };
}

if (import.meta.main) {
  const [image, runtimeDigest, version, modelUrl, model, credentialPolicy] = Bun.argv.slice(2);
  if (!image || !runtimeDigest || !version || !modelUrl || !model)
    throw new Error(
      "Pass image@sha256:digest, runtime digest, version, model URL, model name and optional credential policy.",
    );
  console.log(
    JSON.stringify(hermesTemplate({ image, runtimeDigest, version, modelUrl, model, credentialPolicy }), null, 2),
  );
}
