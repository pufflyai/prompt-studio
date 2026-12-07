import { Button } from "@ui-sdk/react/button";
import { LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

export const SetupLoading = ({ onSkip }: { onSkip(): void }) => {
  const { t } = useTranslation("common");
  return (
    <>
      <header className="onboarding-header">
        <h1>{t("onboarding.loading")}</h1>
        <Button data-size="sm" data-variant="ghost" onClick={onSkip}>
          {t("onboarding.skip")}
        </Button>
      </header>
      <div className="onboarding-loading" role="status" aria-label={t("onboarding.loading")}>
        <LoaderCircle size={16} aria-hidden />
      </div>
    </>
  );
};
