import { variants } from "../../workbench/canvases/example-frame";
import * as BrowserSignInRequiredExamples from "../components/browser-sign-in-required.examples";
import * as HarnessBrowserProgressExamples from "./harness-browser-progress.examples";

export default { title: "Product/Account/Sign-in" };

export const Starting = {
  name: "Agent sign-in",
  ...variants(HarnessBrowserProgressExamples.default, {
    Starting: HarnessBrowserProgressExamples.Starting,
    "Device code": HarnessBrowserProgressExamples.DeviceCode,
    "Browser link": HarnessBrowserProgressExamples.BrowserLink,
    "Signing out": HarnessBrowserProgressExamples.SigningOut,
    "Provider choice": HarnessBrowserProgressExamples.ProviderChoice,
    "API key": HarnessBrowserProgressExamples.ApiKey,
  }),
};

export const Light = {
  name: "Browser sign-in required",
  fullscreen: true,
  ...variants(BrowserSignInRequiredExamples.default, {
    Light: BrowserSignInRequiredExamples.Light,
    Dark: BrowserSignInRequiredExamples.Dark,
  }),
};
