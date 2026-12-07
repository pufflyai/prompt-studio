import "@pstdio/ui/style.css";

import { createWebviewQueryClient, defineExtensionView } from "@pstdio/sdk/extensions";
import type { ComponentProps } from "react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { PlannerGuestTheme } from "../../planner-guest-theme";
import { autoBuildPageRef } from "../contracts";
import { AutoBuildControl } from "./auto-build-control";
import { createPlanClient } from "./use-plan";

function TimelineActions(props: Pick<ComponentProps<typeof AutoBuildControl>, "host" | "t">) {
  const { host, t } = props;
  const [client] = useState(() => createPlanClient(host));
  return (
    <PlannerGuestTheme>
      <div style={{ display: "flex", height: "100dvh", minWidth: 0, alignItems: "center", justifyContent: "end" }}>
        <AutoBuildControl
          host={host}
          t={t}
          client={client}
          onOpen={() =>
            void client.navigation.open({
              kind: "dialog",
              page: autoBuildPageRef,
            })
          }
        />
      </div>
    </PlannerGuestTheme>
  );
}
export default defineExtensionView({
  render({ mount, host, t }) {
    const root = createRoot(mount);
    root.render(<TimelineActions host={host} t={t} />);
    return () => {
      root.unmount();
      createWebviewQueryClient(host).dispose();
    };
  },
});
