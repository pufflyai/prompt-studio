import { frame, variants } from "../../example-frame";
import * as EditingSessionsExamples from "../editing-sessions/editing-sessions.examples";
import * as GenericCollectionRendererExamples from "../generic-collection-renderer/generic-collection-renderer.examples";
import * as RenderersExamples from "../renderers/renderers.examples";
import * as ResourceMenuSlotsExamples from "../resource-menu-slots/resource-menu-slots.examples";
import * as ApiExamples from "./api.examples";

export default { title: "Product/Reference/Extension views" };

export const StaticPlacement = {
  name: "Panels and pages",
  ...variants(ApiExamples.default, {
    "Static placement": ApiExamples.StaticPlacement,
    "Tab presentation": ApiExamples.TabPresentation,
    "Page replacement": ApiExamples.PageReplacement,
  }),
};

export const ResourceTabs = { name: "Resource placement", ...frame(ApiExamples.default, ApiExamples.ResourceTabs) };

export const TwoResourceKinds = {
  name: "Resource menus",
  fullscreen: true,
  ...frame(ResourceMenuSlotsExamples.default, ResourceMenuSlotsExamples.TwoResourceKinds),
};

export const ExtensionOwnedRules = {
  name: "Extension rules",
  fullscreen: true,
  ...frame(GenericCollectionRendererExamples.default, GenericCollectionRendererExamples.ExtensionOwnedRules),
};

export const ChooseRenderer = {
  name: "Renderers",
  ...variants(RenderersExamples.default, {
    "0. Choose a renderer": RenderersExamples.ChooseRenderer,
    "1. React view": RenderersExamples.ReactView,
    "2. Tree": RenderersExamples.Tree,
    "3. Controls": RenderersExamples.Controls,
    "4. Data table": RenderersExamples.DataTable,
    "5. Kanban": RenderersExamples.Kanban,
    "6. File": RenderersExamples.File,
    "7. Webview": RenderersExamples.Webview,
  }),
};

export const Playground = {
  name: "Shared editing",
  fullscreen: true,
  ...variants(EditingSessionsExamples.default, {
    Playground: EditingSessionsExamples.Playground,
    "Held saves and gestures": EditingSessionsExamples.HeldSavesAndGestures,
    "Failed save retry": EditingSessionsExamples.FailedSaveRetry,
  }),
};
