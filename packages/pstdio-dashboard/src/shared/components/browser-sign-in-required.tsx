import { EmptyState } from "@pstdio/ui";
import { SquareTerminal } from "lucide-react";
import { useTranslation } from "react-i18next";

// A page load never signs a browser in. `pst` and the desktop app give it a session (ADR 0054).
export const BrowserSignInRequired = () => {
  const { t } = useTranslation();

  return (
    <div
      className="dashboard-row"
      style={{ justifyContent: "center", minHeight: "100dvh", width: "100%", backgroundColor: "var(--ui-background)" }}
    >
      <EmptyState
        icon={<SquareTerminal />}
        title={t("browserSignIn.title")}
        description={t("browserSignIn.description")}
      >
        <code>pst</code>
      </EmptyState>
    </div>
  );
};
