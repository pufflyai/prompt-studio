import { Text } from "@chakra-ui/react";
import type { DesktopNotificationBridge, NotificationAccess } from "pstdio-api-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n/config";
import { subscribeCollections } from "@/lib/sync/collections";
import { desktopSources } from "@/lib/sync/desktop-signals";
import type { WorkbenchModuleContribution } from "@/workbench/public/index";
import { DesktopNotificationSettings } from "./components/desktop-notifications";

const Panel = (props: { bridge: DesktopNotificationBridge }) => {
  const { bridge } = props;
  const { t } = useTranslation("settings");
  const [sources, setSources] = useState(() => desktopSources());
  const [access, setAccess] = useState<NotificationAccess>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const refresh = () => void bridge.read().then(setAccess, () => setError(true));
    const off = bridge.onChange(refresh);
    refresh();
    window.addEventListener("focus", refresh);
    const stop = subscribeCollections((change) => {
      if (!change || change.table === "extension_instances" || change.table === "installed_extension_sources")
        setSources(desktopSources());
    });
    return () => {
      window.removeEventListener("focus", refresh);
      stop();
      off();
    };
  }, [bridge]);
  return (
    <>
      {error && (
        <Text role="alert" textStyle="body/S">
          {t("desktopAlerts.error")}
        </Text>
      )}
      {access && (
        <DesktopNotificationSettings
          {...access}
          sources={sources}
          test={() => void bridge.test().catch(() => setError(true))}
          save={(settings) => {
            setError(false);
            setAccess({ ...access, settings });
            void bridge.save(settings, access.settings).catch(() => {
              setAccess(access);
              setError(true);
            });
          }}
        />
      )}
    </>
  );
};

export const createDesktopNotificationsModule = (): WorkbenchModuleContribution => ({
  id: "dashboard.desktop-alerts",
  activate(ctx) {
    const bridge = typeof window !== "undefined" && window.promptStudioDesktop?.notifications;
    if (!bridge) return;
    const viewId = "dashboard.settings.desktop-alerts";
    const title = () => i18n.t("desktopAlerts.title", { ns: "settings" });
    const view = ctx.views.registerView({
      id: viewId,
      get title() {
        return title();
      },
      body: { kind: "react", render: () => <Panel bridge={bridge} /> },
    });
    const panel = ctx.settings.registerPanel({
      kind: "view",
      id: "desktop-alerts",
      get title() {
        return title();
      },
      section: "workbench",
      scope: "global",
      order: 25,
      icon: "Bell",
      viewId,
    });
    return {
      dispose() {
        panel.dispose();
        view.dispose();
      },
    };
  },
});
