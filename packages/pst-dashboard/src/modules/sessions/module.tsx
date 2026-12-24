import type { WorkbenchModuleContribution } from "@/workbench/public/index";
import { registerOpenSessionDraft } from "./open-session-draft";
import { registerSessionProviderCompatibility } from "./session-provider-compatibility";
import { registerSessionResourceRetention } from "./session-resource-retention";
import { registerSessionResourceSync } from "./session-resource-sync";
import { registerSessionsWidgetFlag } from "./sessions-widget-flag";

/** Core owns canonical identity and resource lifetime; Sessions owns all presentation. */
export const createSessionsModule = () =>
  ({
    id: "dashboard.sessions",
    activate(ctx) {
      ctx.resources.registerKind({
        kind: "session",
        label: "Session",
        icon: "message-circle",
      });
      ctx.resources.registerKind({ kind: "session-draft", label: "Session draft", icon: "message-circle" });
      const openDraft = registerOpenSessionDraft(ctx);
      const compatibility = registerSessionProviderCompatibility(ctx);
      const stopSync = registerSessionResourceSync(ctx);
      const stopRetention = registerSessionResourceRetention(ctx);
      const widgetFlag = registerSessionsWidgetFlag(ctx);
      return {
        dispose() {
          openDraft.dispose();
          compatibility.dispose();
          stopSync();
          stopRetention();
          widgetFlag.dispose();
        },
      };
    },
  }) satisfies WorkbenchModuleContribution;
