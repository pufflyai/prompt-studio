import { test } from "bun:test";
import { expectPackagedDependencyBlockers } from "./packaged-planner-blockers-smoke";
import { commandRunner, configurePlannerWorkflow, withPackagedPlanner } from "./packaged-planner-helpers";
import { expectPackagedPlannerMilestones } from "./packaged-planner-milestones-smoke";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";

setupPackagedSmokeTests();

// Both journeys exhausted Linux CI's 30 s while commands were still progressing,
// after 15–16 s of cold project setup. PS-1232: user-authorized setup/test allowance.
const plannerTestTimeout = 120_000;

test(
  "packaged Planner keeps milestones, attention, and review requests",
  () => withPackagedPlanner(expectPackagedPlannerMilestones, ["workbench-fixture", "pstdio-workspaces"]),
  plannerTestTimeout,
);
test(
  "packaged Planner keeps dependency blockers",
  () =>
    withPackagedPlanner(
      async (input) => {
        const execute = commandRunner(input);
        await configurePlannerWorkflow(execute);
        await expectPackagedDependencyBlockers({ ...input, execute });
      },
      ["pstdio-workspaces"],
    ),
  plannerTestTimeout,
);
