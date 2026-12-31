import { frame, variants } from "../../example-frame";
import * as BreadcrumbActionsExamplesExamples from "../header/breadcrumb-actions.examples";
import * as BreadcrumbActionsExamples from "./breadcrumb-actions.examples";
import * as BreadcrumbDocumentExamples from "./breadcrumb-document.examples";
import * as PageContextExamples from "./page-context.examples";
import * as PageGroupingExamples from "./page-grouping.examples";

export default { title: "Product/Workbench/Navigation/Breadcrumbs" };

export const ParentResourceAndDocument = {
  name: "Document breadcrumb",
  ...frame(BreadcrumbDocumentExamples.default, BreadcrumbDocumentExamples.ParentResourceAndDocument),
};

export const SelectedNote = {
  name: "Resource actions",
  ...variants(BreadcrumbActionsExamples.default, {
    "Selected note": BreadcrumbActionsExamples.SelectedNote,
    "Optimistic resource actions": BreadcrumbActionsExamples.OptimisticResourceActions,
  }),
};

export const CollectionDocument = {
  name: "Page context",
  fullscreen: true,
  ...variants(PageContextExamples.default, {
    "Collection document": PageContextExamples.CollectionDocument,
    "Routed resource": PageContextExamples.RoutedResource,
    "Routed context view": PageContextExamples.RoutedContextView,
    "Page composer": PageContextExamples.PageComposer,
    "Session status": PageContextExamples.SessionStatus,
  }),
};

export const Landing = {
  name: "Page grouping breadcrumbs",
  fullscreen: true,
  ...variants(PageGroupingExamples.default, {
    Landing: PageGroupingExamples.Landing,
    "Selected resource": PageGroupingExamples.SelectedResource,
    "Renderer label": PageGroupingExamples.RendererLabel,
    "Browser parent": PageGroupingExamples.BrowserParent,
  }),
};

export const ResourcePage = {
  name: "Page actions",
  fullscreen: true,
  ...variants(BreadcrumbActionsExamplesExamples.default, {
    "Resource page": BreadcrumbActionsExamplesExamples.ResourcePage,
    "Plain page": BreadcrumbActionsExamplesExamples.PlainPage,
    "Contributed panel actions": BreadcrumbActionsExamplesExamples.ContributedPanelActions,
    "Planner cleanup board": BreadcrumbActionsExamplesExamples.PlannerCleanupBoard,
  }),
};
