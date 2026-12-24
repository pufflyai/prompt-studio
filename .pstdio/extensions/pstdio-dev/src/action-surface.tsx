import type { ViewRef } from "@pstdio/sdk/extensions";
import { type CommandRef, workspaceSlots } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ViewPanel } from "@pstdio/sdk/extensions/components";
import { openInIsolationCommand, stopIsolationCommand } from "./isolation-commands";

export const createSurface = (owner: ViewRef, view: ViewRef, openInVscode: CommandRef) =>
  composeSurface(
    <>
      <Action command={openInVscode} slot={workspaceSlots.headerOverflow} label="Open in VS Code" icon="code" />
      <Action
        command={openInIsolationCommand.ref}
        slot={workspaceSlots.headerOverflow}
        label="Open in isolation"
        icon="container"
      />
      <Action
        command={stopIsolationCommand.ref}
        slot={workspaceSlots.headerOverflow}
        label="Stop isolation"
        icon="square"
      />
      <ViewPanel id="run-options" owner={owner} view={view} side="right" />
    </>,
  );
