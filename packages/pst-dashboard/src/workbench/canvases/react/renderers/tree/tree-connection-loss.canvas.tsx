import { frame, variants } from "../../../example-frame";
import * as TreeConnectionLossExamples from "./tree-connection-loss.examples";
import * as TreeNavigationLoadingExamples from "./tree-navigation-loading.examples";
import * as TreeNavigationRecoveryExamples from "./tree-navigation-recovery.examples";
import * as TreeStructureLoadingExamples from "./tree-structure-loading.examples";

export default { title: "Product/Workbench/Navigation/Tree/Loading and recovery" };

export const InitialConnectionFailure = {
  name: "Navigation connection loss",
  ...variants(TreeConnectionLossExamples.default, {
    "Initial connection failure": TreeConnectionLossExamples.InitialConnectionFailure,
    "Local read during outage": TreeConnectionLossExamples.LocalReadDuringOutage,
    "Retain completed navigation": TreeConnectionLossExamples.RetainCompletedNavigation,
  }),
};

export const RetainNavigation = {
  name: "Retain navigation",
  ...frame(TreeConnectionLossExamples.default, TreeConnectionLossExamples.RetainNavigation),
};

export const PageChange = {
  name: "Tree navigation loading",
  fullscreen: true,
  ...variants(TreeNavigationLoadingExamples.default, {
    "Page change": TreeNavigationLoadingExamples.PageChange,
    "Page owned actions": TreeNavigationLoadingExamples.PageOwnedActions,
    "Slow project navigation": TreeNavigationLoadingExamples.SlowProjectNavigation,
    "Owner removal": TreeNavigationLoadingExamples.OwnerRemoval,
  }),
};

export const FailedRefresh = {
  name: "Navigation recovery",
  fullscreen: true,
  ...variants(TreeNavigationRecoveryExamples.default, {
    "Failed refresh": TreeNavigationRecoveryExamples.FailedRefresh,
    "Initial failure": TreeNavigationRecoveryExamples.InitialFailure,
  }),
};

export const PendingContents = {
  name: "Progressive loading",
  fullscreen: true,
  ...variants(TreeStructureLoadingExamples.default, {
    "Pending contents": TreeStructureLoadingExamples.PendingContents,
    "Group menu while contents arrive": TreeStructureLoadingExamples.GroupMenuWhileContentsArrive,
  }),
};
