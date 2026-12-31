import { frame, variants } from "../../../example-frame";
import * as TreeChromeContinuityExamples from "./tree-chrome-continuity.examples";
import * as TreeGroupsExamples from "./tree-groups.examples";
import * as TreeModeReturnExamples from "./tree-mode-return.examples";

export default { title: "Product/Workbench/Navigation/Tree/Groups and modes" };

export const RenamedMode = {
  name: "Return to a project",
  fullscreen: true,
  ...variants(TreeModeReturnExamples.default, {
    "Renamed mode": TreeModeReturnExamples.RenamedMode,
    "Without header items": TreeModeReturnExamples.WithoutHeaderItems,
    "Keyboard return": TreeModeReturnExamples.KeyboardReturn,
    "Go to project": TreeModeReturnExamples.GoToProject,
  }),
};

export const Project = {
  name: "Project",
  fullscreen: true,
  ...frame(TreeModeReturnExamples.default, TreeModeReturnExamples.Project),
};

export const TreeGroups = {
  name: "Tree groups",
  fullscreen: true,
  ...variants(TreeGroupsExamples.default, {
    Default: TreeGroupsExamples.Default,
    "Count badges": TreeGroupsExamples.CountBadges,
    "Create and rename": TreeGroupsExamples.CreateAndRename,
    "Mode chrome groups": TreeGroupsExamples.ModeChromeGroups,
    "Reorder groups": TreeGroupsExamples.ReorderGroups,
  }),
};

export const OpenTicket = {
  name: "Return from a ticket",
  fullscreen: true,
  ...variants(TreeChromeContinuityExamples.default, {
    "Open ticket": TreeChromeContinuityExamples.OpenTicket,
    "Return to project": TreeChromeContinuityExamples.ReturnToProject,
  }),
};
