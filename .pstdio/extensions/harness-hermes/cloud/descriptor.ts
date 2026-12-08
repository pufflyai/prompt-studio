const artifact = "/opt/pocketcoder/supervisor.js";
const digest = new Bun.CryptoHasher("sha256").update(await Bun.file(artifact).bytes()).digest("hex");
await Bun.write(
  "/opt/pocketcoder/workload.json",
  JSON.stringify({
    format: "pocketcoder.image/v1",
    codeRoots: ["/opt/pocketcoder", "/opt/pstdio-hermes", "/opt/hermes", "/usr", "/bin", "/lib", "/sbin"],
    runtime: {
      protocol: "pocketcoder.workload/v1",
      digest: `sha256:${digest}`,
      artifact,
      command: ["/usr/local/bin/bun", artifact, "supervise", "--launch-input", "/run/pocketcoder/input"],
      entrypoint: [],
      capabilities: ["workspace-services"],
    },
    adapters: {},
  }),
);

export {};
