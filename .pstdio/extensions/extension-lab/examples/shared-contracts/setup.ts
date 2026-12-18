import { copyFile, cp, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// Materialize three independent packages so each source can be disabled in Extensions.
// Use the checkout's staged SDK until the Lab can pin a published release.
const target = Bun.argv[2];
if (!target) throw new Error("Pass a disposable project folder.");
const sdk = resolve(import.meta.dir, "../../../../../packages/sdk/.publish");
if (!(await Bun.file(join(sdk, "package.json")).exists())) throw new Error("Build packages/sdk first.");
const extensions = resolve(target, ".pstdio/extensions");
await mkdir(extensions, { recursive: true });
for (const name of ["dashboard", "mail", "issues"]) {
  const folder = join(extensions, `contract-${name}`);
  await mkdir(folder);
  const copy = (from: string, to = from) => copyFile(join(import.meta.dir, `${from}.ts`), join(folder, `${to}.ts`));
  await copy("contract");
  if (name === "dashboard") {
    await copy("consumer", "extension");
    await copy("results");
  } else {
    await copy("provider", "extension");
    await copy(name, "data");
  }
  await cp(sdk, join(folder, "sdk"), { recursive: true });
  await writeFile(
    join(folder, "package.json"),
    JSON.stringify({
      name,
      dependencies: { "@pstdio/sdk": "file:./sdk" },
      publisher: "example",
      version: "0.1.0",
      main: "./extension.ts",
      engines: { pstdio: "^0.6.7" },
      pstdio: { scope: "repo" },
    }),
  );
  const install = Bun.spawn(["bun", "install", "--ignore-scripts", "--linker", "hoisted"], {
    cwd: folder,
    stdout: "inherit",
    stderr: "inherit",
  });
  if ((await install.exited) !== 0) throw new Error("Could not install example dependencies.");
}
