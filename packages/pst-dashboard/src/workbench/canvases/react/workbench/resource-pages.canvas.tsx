import { frame, variants } from "../../example-frame";
import * as EmptyPanelExamples from "../region/empty-panel.examples";
import * as ModeChromeExamples from "../region/mode-chrome.examples";
import * as NewResourceCardsExamples from "../region/new-resource-cards.examples";
import * as PageContentExamples from "../region/page-content.examples";
import * as ResourcePagesExamples from "./resource-pages.examples";

export default { title: "Product/Workbench/Panels/Pages and empty states" };

export const Interactive = {
  name: "Move a page",
  fullscreen: true,
  ...frame(ResourcePagesExamples.default, ResourcePagesExamples.Interactive),
};

export const AvailableTabs = {
  name: "Empty panel",
  fullscreen: true,
  ...variants(EmptyPanelExamples.default, {
    "Available tabs": EmptyPanelExamples.AvailableTabs,
    "Narrow panel": EmptyPanelExamples.NarrowPanel,
    "Shortcut preview": EmptyPanelExamples.ShortcutPreview,
    "Open in side": EmptyPanelExamples.OpenInSide,
    "Open in bottom": EmptyPanelExamples.OpenInBottom,
    "Custom placeholders": EmptyPanelExamples.CustomPlaceholders,
    "Selecting mode": EmptyPanelExamples.SelectingMode,
    "Tabs disabled": EmptyPanelExamples.TabsDisabled,
  }),
};

export const NavigateAndReturn = {
  name: "Return to a view",
  ...frame(ModeChromeExamples.default, ModeChromeExamples.NavigateAndReturn),
};

export const CreateFromCardAndMenu = {
  name: "New resource cards",
  fullscreen: true,
  ...variants(NewResourceCardsExamples.default, {
    "Create from card and menu": NewResourceCardsExamples.CreateFromCardAndMenu,
    "Create from number": NewResourceCardsExamples.CreateFromNumber,
  }),
};

export const SingleViewPage = {
  name: "Page content",
  fullscreen: true,
  ...variants(PageContentExamples.default, {
    "Single view page": PageContentExamples.SingleViewPage,
    "Move content back": PageContentExamples.MoveContentBack,
    "Custom empty view": PageContentExamples.CustomEmptyView,
    "Filtered empty view": PageContentExamples.FilteredEmptyView,
    "Closed moved content": PageContentExamples.ClosedMovedContent,
  }),
};
