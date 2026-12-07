import { EmptyState } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { LogIn } from "lucide-react";
import { useTranslation } from "react-i18next";

interface SessionHarnessSignInProps {
  name: string;
  onLogin(): void;
}

export const SessionHarnessSignIn = (props: SessionHarnessSignInProps) => {
  const { name, onLogin } = props;
  const { t } = useTranslation("projects");
  return (
    <EmptyState
      title={t("harnessAccount.loginTitle", { name })}
      description={t("harnessAccount.requiredDescription")}
      icon={<LogIn aria-hidden="true" style={{ width: 48, height: 48, flexShrink: 0 }} />}
    >
      <SdkButton data-size="sm" data-variant="outline" onClick={onLogin}>
        {t("harnessAccount.login")}
      </SdkButton>
    </EmptyState>
  );
};
