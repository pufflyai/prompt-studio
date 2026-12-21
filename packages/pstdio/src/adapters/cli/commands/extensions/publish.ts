import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  createRegistryClient,
  manifestFields,
  packageSha256,
  packExtension,
  readContributionPreview,
  readExtensionPackage,
} from "pst-extensions/distribution";
import { isPackagedRuntime } from "pst-paths";
import type { Arguments, Argv } from "yargs";
import {
  defaultRegistry,
  publisherCredential,
  registryAddress,
  registryMutation,
} from "@/features/extensions/registry-publishing";
export const command = "publish <source>";
export const describe = "Publish an immutable extension release using its publisher credential";
export const builder = (yargs: Argv) =>
  yargs
    .positional("source", { type: "string", demandOption: true })
    .option("registry", { type: "string", default: defaultRegistry })
    .option("credential-file", { type: "string" })
    .option("preview", { type: "string", describe: "Already prepared contribution preview JSON" })
    .option("runtime", { type: "string", describe: "Already prepared runtime archive" })
    .option("source-only", {
      type: "boolean",
      describe: "Publish source without preparing or uploading other artifacts",
    })
    .conflicts("source-only", ["preview", "runtime"]);

const readPublicationManifest = async (bytes: Uint8Array, registry: string) => {
  const { manifest, files } = await readExtensionPackage(bytes);
  const { error } = manifestFields(await files.get("package.json")!.json(), "publish");
  if (error) {
    // A retry can repair metadata only for the exact archive already stored by this registry.
    const releases = await createRegistryClient(registryAddress(registry)).versions(manifest.id);
    const existing = releases.find((release) => release.version === manifest.version);
    if (!existing || existing.sha256 !== packageSha256(bytes)) throw new Error(error);
  }
  return manifest;
};

export const handler = async (
  argv: Arguments<{
    source: string;
    registry: string;
    "credential-file"?: string;
    preview?: string;
    runtime?: string;
    "source-only"?: boolean;
  }>,
) => {
  const work = await mkdtemp(join(tmpdir(), "pstdio-publish-"));
  try {
    const source = resolve(argv.source);
    const bytes = source.endsWith(".tgz")
      ? await Bun.file(source).bytes()
      : (await packExtension(source, "local")).bytes;
    const manifest = await readPublicationManifest(bytes, argv.registry);
    let preview = argv.preview && resolve(argv.preview);
    let runtime = argv.runtime && resolve(argv.runtime);
    if (!argv["source-only"] && !preview && !runtime) {
      const archive = join(work, "source.tgz");
      await Bun.write(archive, bytes);
      // Do not inherit CI secrets, device credentials or the user's credential home.
      const env: Record<string, string> = { HOME: work, USERPROFILE: work, PSTDIO_HOME: join(work, "home") };
      for (const key of ["PATH", "SystemRoot", "TMPDIR", "TEMP", "TMP", "COMSPEC"])
        if (process.env[key]) env[key] = process.env[key]!;
      const entry = process.argv[1];
      const args = isPackagedRuntime() ? [process.execPath, "extensions"] : [process.execPath, entry!, "extensions"];
      const prepared = join(work, "prepared");
      const child = Bun.spawn([...args, "prepare-publication", archive, "--out-dir", prepared], {
        env,
        stdout: "inherit",
        stderr: "inherit",
      });
      if ((await child.exited) !== 0) throw new Error("Extension release preparation failed");
      preview = join(prepared, "preview.json");
      runtime = join(prepared, "runtime.tgz");
    }
    const previewBytes = preview ? await Bun.file(preview).bytes() : undefined;
    if (previewBytes)
      readContributionPreview(previewBytes, {
        id: manifest.id,
        version: manifest.version,
        sha256: packageSha256(bytes),
      });
    const token = await publisherCredential(argv.registry, manifest.publisher, argv["credential-file"]);
    const api = `/api/${manifest.publisher}/${manifest.name}/${manifest.version}`;
    await registryMutation(argv.registry, "/api/-/publish", token, "POST", bytes, "application/gzip");
    if (previewBytes)
      await registryMutation(argv.registry, `${api}/preview`, token, "POST", previewBytes, "application/json");
    if (runtime)
      await registryMutation(
        argv.registry,
        `${api}/bundles`,
        token,
        "POST",
        await Bun.file(runtime).bytes(),
        "application/gzip",
      );
    console.log(`Published ${manifest.id}@${manifest.version}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
};
