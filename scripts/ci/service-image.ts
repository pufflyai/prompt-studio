import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

interface Descriptor {
  mediaType: string;
  digest: string;
  annotations?: Record<string, string>;
}

export const serviceIndex = (manifests: Descriptor[], service: string) => {
  const index = manifests[0];
  const tag = index?.annotations?.["io.containerd.image.name"];
  if (
    manifests.length !== 1 ||
    index?.mediaType !== "application/vnd.oci.image.index.v1+json" ||
    !/^sha256:[a-f0-9]{64}$/.test(index.digest) ||
    !tag ||
    !/^ghcr\.io\/[a-z0-9._/-]+:[a-zA-Z0-9._-]+$/.test(tag) ||
    !tag.split(":")[0]?.endsWith(`/${service}`)
  )
    throw new Error(`Invalid production image index for ${service}`);
  return { tag, digest: index.digest };
};

export const run = (command: string[]) => {
  const result = spawnSync(command[0]!, command.slice(1), { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (result.status !== 0) throw new Error(`Production service input failed: ${command.join(" ")}`);
  return result.stdout.trim();
};

export const loadServiceImage = (service: string, path: string) => {
  run(["docker", "load", "--input", path]);
  const read = (file: string) => JSON.parse(run(["tar", "-xOf", path, file]));
  if (service === "psx") {
    const tag = read("manifest.json")[0]?.RepoTags?.[0];
    if (!/^ghcr\.io\/[a-z0-9._/-]+\/psx:[a-zA-Z0-9._-]+$/.test(tag)) throw new Error("Invalid PSX image tag");
    return { tag, digest: run(["docker", "image", "inspect", tag, "--format", "{{.Id}}"]) };
  }
  const image = serviceIndex(read("index.json").manifests, service);
  if (run(["docker", "image", "inspect", image.tag, "--format", "{{.Id}}"]) !== image.digest)
    throw new Error(`Docker did not load the complete ${service} index`);
  return image;
};

if (import.meta.main) {
  const service = process.env.SERVICE!;
  const { digest } = loadServiceImage(service, process.argv[2]!);
  const version = JSON.parse(readFileSync("package.json", "utf8")).packageManager;
  for (const arch of service === "psx" ? ["amd64"] : ["amd64", "arm64"]) {
    const args = ["docker", "run", "--rm", "--pull=never", "--platform", `linux/${arch}`, "--entrypoint"];
    const bun = [...args, "bun", "-e", "SMOKE_MODULE", "-e", "SMOKE_EXPORT", digest];
    if (`bun@${run([...bun, "--version"])}` !== version) throw new Error(`Unexpected Bun runtime on ${arch}`);
    run([
      ...bun,
      "-e",
      `
      if (process.arch !== "${arch === "amd64" ? "x64" : "arm64"}") throw new Error("Wrong service architecture");
      const module = await import(process.env.SMOKE_MODULE);
      if (typeof module[process.env.SMOKE_EXPORT] !== "function") throw new Error("Built service export is missing");
    `,
    ]);
    if (service === "relay") console.log(run([...args, "alloy", digest, "--version"]));
    console.log(`${service} linux/${arch} passed with ${version} at ${digest}`);
  }
}
