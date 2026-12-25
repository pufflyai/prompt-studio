import type { createExtensionScheduler } from "./features/extensions/extension-scheduler";
import type { createTerminalSupervisor } from "./features/extensions/extension-terminal-runtime";
import type { RuntimeActivitySummary, RuntimeHost } from "./features/runtime/routes";
import type { RuntimeAdmission } from "./features/runtime/runtime-admission";
import { createBrowserSessions } from "./features/runtime/runtime-auth";
import { shutdownLogger } from "./lib/logger";
import type { createSessionService } from "./services/session-service";

export const createRuntimeRouteDeps = (input: {
  admission: RuntimeAdmission;
  extensionScheduler: ReturnType<typeof createExtensionScheduler>;
  host: RuntimeHost | undefined;
  sessionService: ReturnType<typeof createSessionService>;
  terminalSupervisor: ReturnType<typeof createTerminalSupervisor>;
}) => {
  if (!input.host) return undefined;

  const activeSessions = async () => {
    const rows = await Promise.all(
      (["queued", "in_progress", "awaiting_input"] as const).map((status) => input.sessionService.listByStatus(status)),
    );
    return rows.flat().map((session) => ({ id: session.id, label: session.title }));
  };

  return {
    host: input.host,
    admission: input.admission,
    browserSessions: createBrowserSessions(),
    activity: async () => ({
      sessions: await activeSessions(),
      terminals: await input.terminalSupervisor.activity(),
      jobs: input.extensionScheduler.activity(),
    }),
    cancelActivity: async ({ sessions }: RuntimeActivitySummary) => {
      // A harness that fails to stop must not keep the runtime up; shutdown closes its worker anyway.
      const cancelled = await Promise.allSettled(
        sessions.map((session) => input.sessionService.cancel(session.id, { shutdownGraceMs: 5_000 })),
      );
      for (const [index, result] of cancelled.entries())
        if (result.status === "rejected")
          shutdownLogger.warn(
            { err: result.reason, event: "runtime.shutdown.session_cancel_failed", session_id: sessions[index]!.id },
            "A session did not stop before shutdown",
          );
      await Promise.all([input.terminalSupervisor.dispose(), input.extensionScheduler.dispose()]);
    },
  };
};
