import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupReviewCompose } from "./local-review-compose";
import { readReviewSource } from "./local-review-source";
import { executeReview } from "./local-review-worker";
import { type PlannedRun, validateTestPlan } from "./test-plan";
import { testPlanSetup } from "./test-plan-setup";
import { testPlanSource } from "./test-plan-source";
import { readWorkspacePackages } from "./workspace-packages";

const root = process.cwd();
const directory = "test-results/ci";
const inventory = join(directory, "review.json");

// Keep the queue's expensive shards. Combine short jobs to avoid paying for a new
// checkout and install per package. Never split the files of an assigned run.
const group = (run: PlannedRun) => {
  if (!run.job) throw new Error(`Missing review job for ${run.id}`);
  if (run.priority === "P0" && run.job.startsWith("database-")) return "database-unit";
  if (run.job === "repository") return "contracts";
  if (run.runner === "integration" || run.job.startsWith("contracts-")) return "contracts";
  if (run.smoke || run.job === "local-additions") return "smoke-and-additions";
  // Pair adjacent shards on broad reviews. Each keeps its own identity and evidence.
  const shard = /^(.*)-(\d+)\/(\d+)$/.exec(run.job);
  if (shard && Number(shard[3]) >= 4) return `${shard[1]}-pair-${Math.ceil(Number(shard[2]) / 2)}`;
  return run.job;
};

const planReview = async () => {
  const review = readReviewSource(root, "origin/main");
  if (review.dirty) throw new Error("Hosted review requires a clean checkout");
  const { testPlan } = review.plan;
  validateTestPlan(testPlan);
  const groups = new Set(testPlan.runs.map(group));
  const matrix = [...groups].map((name) => {
    const runners = testPlan.runs.filter((run) => group(run) === name).map((run) => run.runner);
    return {
      name,
      browser: runners.some((runner) => !["bun", "api", "integration"].includes(runner)),
      webkit: runners.includes("packaged-browser"),
    };
  });
  matrix.push({ name: "checks", browser: false, webkit: false });
  await Bun.write(inventory, JSON.stringify(review));
  await Bun.write(join(directory, "plan.json"), JSON.stringify(testPlan));
  appendFileSync(process.env.GITHUB_OUTPUT!, `matrix=${JSON.stringify(matrix)}\n`);
  console.log(
    `Review ${review.head} against ${review.mergeBase}: ${review.plan.selected.length} files, ${testPlan.runs.length} runs.`,
  );
};

const runGroup = async (name: string) => {
  const review: ReturnType<typeof readReviewSource> = await Bun.file(inventory).json();
  const { plan } = review;
  validateTestPlan(plan.testPlan, testPlanSource(root));
  const runs = plan.testPlan.runs.filter((run) => group(run) === name);
  if (name === "checks") {
    // setup-ci-cache generated the theme declarations in this install.
    plan.setup = plan.setup.filter((step) => step.id === "build-test-dependencies");
  } else {
    if (!runs.length) throw new Error(`Unknown hosted review group: ${name}`);
    plan.staticChecks = [];
    plan.packageChecks = [];
    plan.setup = testPlanSetup(".", runs, readWorkspacePackages(root));
    const build = plan.setup.find((step) => step.id === "build-test-dependencies");
    if (runs.some((run) => run.smoke)) build?.command.push("--scope", "pstdio-dashboard");
  }
  process.env.PSTDIO_LOCAL_REVIEW_COMPOSE_MANIFEST = join(root, directory, "compose-projects.jsonl");
  let status: number;
  try {
    status = await executeReview(
      root,
      review,
      join(directory, "checks.json"),
      process.env.NX_SELF_HOSTED_REMOTE_CACHE_SERVER,
      runs.map((run) => run.id),
    );
  } finally {
    const cleanup = await cleanupReviewCompose(directory);
    if (cleanup.some((entry) => entry.outcome !== "success")) {
      console.error("Review cleanup failed", cleanup);
      status = 1;
    }
  }
  return status;
};

if (process.argv[2] === "plan") await planReview();
else if (process.env.REVIEW_GROUP) process.exitCode = await runGroup(process.env.REVIEW_GROUP);
else throw new Error("Missing hosted review group");
