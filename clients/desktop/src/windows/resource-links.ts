import type { App } from "electron";
import { parseResourceLink, type ResourceRef } from "pst-api-contracts/extension-kernel";
import { focusPrimaryWindow } from "../security/apply-window-security";
import type { DesktopWindowController } from "./window-controller";

export const connectResourceLinks = (
  app: App,
  argv: string[],
  primary: () => DesktopWindowController | null,
  projectWindow: (projectId: string) => DesktopWindowController | undefined,
) => {
  // The OS can deliver a link before any window exists. Keep the latest intent until
  // its workbench subscribes, including during sign-in or a renderer reload.
  let pending: { resource: ResourceRef; owner?: DesktopWindowController } | undefined;
  const receive = (uri: string) => {
    const resource = parseResourceLink(uri);
    if (!resource?.projectId) return false;
    const owner = projectWindow(resource.projectId);
    pending = { resource, owner };
    const controller = owner ?? primary();
    focusPrimaryWindow(controller?.window ?? null);
    controller?.notifyResourceLink();
    return true;
  };

  app.on("open-url", (event, url) => {
    event.preventDefault();
    // A web page can also ask for the app without naming anything in it.
    if (!receive(url)) focusPrimaryWindow(primary()?.window ?? null);
  });
  app.on("second-instance", (_event, args) => {
    if (!args.some(receive)) focusPrimaryWindow(primary()?.window ?? null);
  });
  argv.some(receive);

  return {
    take(controller: DesktopWindowController) {
      if (!pending || (pending.owner ?? primary()) !== controller) return;
      const { resource } = pending;
      pending = undefined;
      return resource;
    },
  };
};
