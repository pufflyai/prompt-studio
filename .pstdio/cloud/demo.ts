import { parseArgs } from "node:util";
import { encodeTours } from "../extensions/pstdio-dev/src/tour/model";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    tour: { type: "string" },
    ref: { type: "string" },
    local: { type: "boolean" },
    name: { type: "string" },
    "timeout-minutes": { type: "string" },
  },
});
if (!values.tour) throw new Error("Provide a demo description with bun run demo --tour <file.json>.");
const encoded = encodeTours(await Bun.file(values.tour).json());
const run = async (cmd: string[], env = process.env) => {
  const child = Bun.spawn(cmd, { env, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  process.exitCode = await child.exited;
};
if (values.local) {
  if (values.ref || values["timeout-minutes"])
    throw new Error("Local demos use the current checkout and run until stopped.");
  await run(["bun", "run", "dev:isolated", "--", ...(values.name ? ["--name", values.name] : [])], {
    ...process.env,
    PSTDIO_PREVIEW_TOUR: encoded,
  });
} else {
  if (values.name) throw new Error("--name is only available for local demos.");
  const ref = values.ref && (await Bun.$`git rev-parse --verify --end-of-options ${values.ref}^{commit}`.text()).trim();
  if (ref) {
    const tour = await Bun.$`git cat-file -e ${ref}:.pstdio/cloud/tour-assets.ts`.quiet().nothrow();
    if (tour.exitCode !== 0) throw new Error("Choose a revision with preview tours or omit --ref to use the checkout.");
  }
  const config = ref
    ? await Bun.$`git show ${ref}:.pstdio/cloud.json`.json()
    : await Bun.file(".pstdio/cloud.json").json();
  // Only base64url characters enter shell syntax. The tour travels with the job, outside the revision.
  const command = `export PSTDIO_PREVIEW_TOUR=${encoded} && ${config.preview.command}`;
  if (command.length > 4096) throw new Error("Shorten the tour to fit Cloud's 4096-character command limit.");
  await run([
    "pst",
    "pstdio.cloud-control",
    "preview",
    "run",
    "--path",
    process.cwd(),
    ...(ref ? ["--ref", ref] : []),
    "--timeout-minutes",
    values["timeout-minutes"] ?? "60",
    "--command",
    command,
  ]);
}
