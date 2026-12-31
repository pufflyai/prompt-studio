import { test } from "bun:test";
import { expectGithubResources } from "./packaged-github-resources-smoke";
import { withPackagedPlanner } from "./packaged-planner-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();
test(
  "GitHub PRs and runs link to sessions and tickets and open on the web",
  async () => {
    await withPackagedPlanner(expectGithubResources, ["github", "workbench-fixture"]);
  },
  // Cold project setup installs the GitHub and Planner fixtures before the first command.
  Math.max(PACKAGED_TEST_TIMEOUT, 60_000),
);
