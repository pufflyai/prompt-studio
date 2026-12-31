import { frame, variants } from "../../example-frame";
import * as FullscreenExamples from "./fullscreen.examples";
import * as FullscreenIframeExamples from "./fullscreen-iframe.examples";
import * as FullscreenPageContentExamples from "./fullscreen-page-content.examples";
import * as FullscreenPlaceholderExamples from "./fullscreen-placeholder.examples";

export default { title: "Product/Workbench/Fullscreen" };

export const ModePolicy = {
  name: "Main fullscreen",
  fullscreen: true,
  ...variants(FullscreenExamples.default, {
    "Mode policy": FullscreenExamples.ModePolicy,
    "Attached side": FullscreenExamples.AttachedSide,
    "Floating side": FullscreenExamples.FloatingSide,
    "Closed side": FullscreenExamples.ClosedSide,
    "Fixed side": FullscreenExamples.FixedSide,
    "Hidden navigation": FullscreenExamples.HiddenNavigation,
    "Rearranged panels": FullscreenExamples.RearrangedPanels,
    "Page and mode continuity": FullscreenExamples.PageAndModeContinuity,
  }),
};

export const GuestKeyboard = {
  name: "Webview keyboard",
  fullscreen: true,
  ...frame(FullscreenIframeExamples.default, FullscreenIframeExamples.GuestKeyboard),
};

export const PageContent = {
  name: "Page content",
  fullscreen: true,
  ...frame(FullscreenPageContentExamples.default, FullscreenPageContentExamples.EnterAndExit),
};

export const Placeholder = {
  name: "Placeholder",
  fullscreen: true,
  ...frame(FullscreenPlaceholderExamples.default, FullscreenPlaceholderExamples.EnterAndExit),
};
