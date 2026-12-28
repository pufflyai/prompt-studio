import { writeFileSync } from "node:fs";
import { join } from "node:path";

// Stands in for the Claude Code CLI: records how it was started, then answers as told.
const [directory, behavior, ...args] = process.argv.slice(2);
const prompt = await Bun.stdin.text();
writeFileSync(join(directory!, "started.json"), JSON.stringify({ pid: process.pid, args, prompt, cwd: process.cwd() }));

if (behavior === "hang") setInterval(() => {}, 1_000);
if (behavior === "answer") console.log(JSON.stringify({ type: "result", is_error: false, result: "Yes, go ahead." }));
if (behavior === "reject") {
  console.log(JSON.stringify({ type: "result", is_error: true, result: "Unknown model." }));
  process.exitCode = 1;
}
