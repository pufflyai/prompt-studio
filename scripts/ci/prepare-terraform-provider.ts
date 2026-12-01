import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const configArgument = process.argv[2];
if (!configArgument) throw new Error("Usage: bun scripts/ci/prepare-terraform-provider.ts <terraform-cli-config>");
const configPath = resolve(configArgument);
const lock = await Bun.file("infra/terraform/validation/.terraform.lock.hcl").text();
const provider = lock.match(/provider "registry\.terraform\.io\/digitalocean\/digitalocean"\s*\{([\s\S]*?)\n\}/)?.[1];
const version = provider?.match(/\bversion\s*=\s*"(\d+\.\d+\.\d+)"/)?.[1];
if (!provider || !version) throw new Error("Missing pinned DigitalOcean provider in the validation dependency lock");
const architectures: Record<string, string> = { x64: "amd64", arm64: "arm64" };
const architecture = architectures[process.arch];
if (!architecture) throw new Error(`Unsupported Terraform validation architecture: ${process.arch}`);
const platform = process.platform === "win32" ? "windows" : process.platform;
const filename = `terraform-provider-digitalocean_${version}_${platform}_${architecture}.zip`;
const url = new URL(
  `https://github.com/digitalocean/terraform-provider-digitalocean/releases/download/v${version}/${filename}`,
);
// ADR 0174: request a fresh signed redirect instead of an expired cached one.
url.searchParams.set("pstdio-validation", randomUUID());
const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
if (!response.ok) throw new Error(`Terraform provider download failed: HTTP ${response.status}`);
const archive = new Uint8Array(await response.arrayBuffer());
const digest = createHash("sha256").update(archive).digest("hex");
const lockedDigests = [...provider.matchAll(/"zh:([a-f0-9]{64})"/g)].map((match) => match[1]);
if (!lockedDigests.includes(digest))
  throw new Error(`Terraform provider archive does not match the committed lock: ${digest}`);

await mkdir(dirname(configPath), { recursive: true });
const mirror = await mkdtemp(join(dirname(configPath), "terraform-provider-"));
const providerDirectory = join(mirror, "registry.terraform.io", "digitalocean", "digitalocean");
await mkdir(providerDirectory, { recursive: true });
await Bun.write(join(providerDirectory, filename), archive);
await Bun.write(
  configPath,
  `provider_installation {
  filesystem_mirror {
    path = ${JSON.stringify(mirror)}
    include = ["registry.terraform.io/digitalocean/digitalocean"]
  }
}
`,
);
console.log(`Prepared locked DigitalOcean provider ${version} for ${platform}/${architecture}`);
