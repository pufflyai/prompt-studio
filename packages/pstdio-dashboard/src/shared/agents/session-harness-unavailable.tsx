import { Button } from "@ui-sdk/react/button";
import { Square, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

interface SessionHarnessUnavailableProps {
  onReviewExtensions: () => void;
  onInterrupt?: () => void;
}

export const SessionHarnessUnavailable = (props: SessionHarnessUnavailableProps) => {
  const { onReviewExtensions, onInterrupt } = props;
  const { t } = useTranslation("projects");
  return (
    <div className="workbench-session-empty">
      <TriangleAlert aria-hidden="true" />
      <h2>{t("harnessAccount.noHarnessTitle")}</h2>
      <p>{t("harnessAccount.noHarnessDescription")}</p>
      <div>
        <Button onClick={onReviewExtensions}>{t("harnessAccount.extensions")}</Button>
        {onInterrupt && (
          <Button aria-label="Stop session" onClick={onInterrupt}>
            <Square />
          </Button>
        )}
      </div>
    </div>
  );
};
