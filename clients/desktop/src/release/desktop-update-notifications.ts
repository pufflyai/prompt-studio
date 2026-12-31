import type { DesktopUpdateNotice, DesktopUpdateOutcome, DesktopUpdatePhase } from "../desktop-api";
import type { DesktopUpdateReceipt } from "./desktop-update-receipt";

interface DesktopUpdateNotificationsOptions {
  currentVersion: string;
  receipt: Pick<DesktopUpdateReceipt, "recordDownload" | "consumeInstalled">;
  recipients?: () => object[];
  onNotice: () => void;
  logError: (error: Error) => void;
}

const progressTitles = {
  checking: "Checking for updates…",
  downloading: "Downloading update…",
} satisfies Record<DesktopUpdatePhase, string>;

export const createDesktopUpdateNotifications = (options: DesktopUpdateNotificationsOptions) => {
  // Transient results go only to windows open at the time. The downloaded version stays available to later windows.
  const deliveries = (notice: DesktopUpdateOutcome) =>
    new WeakMap((options.recipients?.() ?? [options]).map((owner) => [owner, notice] as const));
  let pending = new WeakMap<object, DesktopUpdateOutcome>();
  let pendingInstallation = new WeakMap<object, DesktopUpdateOutcome>();
  // Keep the current phase available after a reload. Null delivers the clear once.
  let progressTitle: string | null | undefined;
  let cleared = new WeakSet<object>();
  const show = (title: string, message: string, level: DesktopUpdateOutcome["level"] = "info") => {
    pending = deliveries({ level, title, message });
    options.onNotice();
  };
  const settle = (title: string, message: string, level?: DesktopUpdateOutcome["level"]) => {
    if (progressTitle) progressTitle = null;
    show(title, message, level);
  };

  return {
    take(downloadedVersion?: string | null, owner: object = options): DesktopUpdateNotice | undefined {
      const outcome = pending.get(owner);
      const installed = pendingInstallation.get(owner);
      pending.delete(owner);
      pendingInstallation.delete(owner);
      const title = progressTitle === null && cleared.has(owner) ? undefined : progressTitle;
      const upgrade = downloadedVersion == null ? downloadedVersion : { version: downloadedVersion };
      if (title === undefined && !installed && upgrade === undefined) return outcome;
      if (title === null) cleared.add(owner);
      return {
        kind: "progress",
        title,
        ...(outcome ? { outcome } : {}),
        ...(installed ? { installed } : {}),
        ...(upgrade === undefined ? {} : { upgrade }),
      };
    },
    progress(phase: DesktopUpdatePhase | undefined) {
      if (!phase && !progressTitle) return;
      if (phase) cleared = new WeakSet();
      progressTitle = phase ? progressTitles[phase] : null;
      options.onNotice();
    },
    notAvailable: () =>
      settle(
        "You're up to date.",
        `You're running Prompt Studio ${options.currentVersion}. There are no newer updates available for this installation.`,
      ),
    downloaded: (version: string) => {
      pending = new WeakMap();
      try {
        options.receipt.recordDownload(version);
      } catch (error) {
        options.logError(error instanceof Error ? error : new Error(String(error)));
      }
      if (progressTitle) progressTitle = null;
      options.onNotice();
    },
    installed: () => {
      try {
        if (options.receipt.consumeInstalled(options.currentVersion)) {
          pendingInstallation = deliveries({
            level: "info",
            title: "Prompt Studio was updated successfully.",
            message: `You're now running Prompt Studio ${options.currentVersion}.`,
          });
          options.onNotice();
        }
      } catch (error) {
        options.logError(error instanceof Error ? error : new Error(String(error)));
      }
    },
    failed: (error: Error) => {
      options.logError(error);
      settle(
        "Prompt Studio couldn't complete the update.",
        "Please try Check for Updates again. If the problem continues, open the application logs for details.",
        "error",
      );
    },
  };
};
