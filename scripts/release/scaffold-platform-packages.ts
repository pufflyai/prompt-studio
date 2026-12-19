import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cliPlatforms } from "./cli-platforms";

const PSTDIO_PKG_JSON = "./packages/pstdio/package.json";
const PLATFORMS_DIR = "./packages/pstdio/dist/platforms";

const { version } = JSON.parse(readFileSync(PSTDIO_PKG_JSON, "utf8"));

for (const { pkg, name, os, cpu, libc, bin } of cliPlatforms) {
  const pkgDir = join(PLATFORMS_DIR, pkg);
  mkdirSync(pkgDir, { recursive: true });

  const packageJson = {
    name,
    version,
    os: [os],
    cpu: [cpu],
    libc: libc ? [libc] : undefined,
    main: "./index.cjs",
    files: ["bin", "index.cjs"],
    repository: { type: "git", url: "https://github.com/pufflyai/prompt-studio" },
    publishConfig: { access: "public" },
  };

  writeFileSync(join(pkgDir, "package.json"), `${JSON.stringify(packageJson, null, "\t")}\n`);

  const indexCjs = `const path = require("node:path");\nmodule.exports = path.join(__dirname, "bin", "${bin}");\n`;
  writeFileSync(join(pkgDir, "index.cjs"), indexCjs);

  console.log(`Scaffolded ${name}@${version}`);
}

console.log(`\nAll ${cliPlatforms.length} platform packages scaffolded.`);
