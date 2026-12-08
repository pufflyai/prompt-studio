import { writeFileSync } from "node:fs";
import { getResultsContext } from "../download-artifact-by-id/results.mts";
import { listArtifactInventory } from "./inventory.mts";

try {
  const names = process.env.INPUT_NAMES?.split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (!names?.length || !process.env.INPUT_PATH) throw new Error("Artifact names and an inventory path are required");
  const inventory = await listArtifactInventory(
    {
      runAttempt: process.env.GITHUB_RUN_ATTEMPT,
      rest: {
        apiUrl: process.env.GITHUB_API_URL ?? "https://api.github.com",
        repository: process.env.GITHUB_REPOSITORY ?? "",
        runId: process.env.GITHUB_RUN_ID ?? "",
        token: process.env["INPUT_GITHUB-TOKEN"] ?? "",
      },
    },
    getResultsContext(),
    names,
  );
  writeFileSync(process.env.INPUT_PATH, `${JSON.stringify(inventory, null, 2)}\n`);
} catch (error) {
  console.log(`::error::${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
