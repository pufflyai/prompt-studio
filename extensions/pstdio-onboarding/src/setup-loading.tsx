import { Button, HStack, Spinner, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
export const SetupLoading = ({ onSkip }: { onSkip(): void }) => {
  const { t } = useTranslation("common");
  return (
    <>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          paddingInline: "var(--pstdio-space-xl)",
          paddingBlock: "var(--pstdio-space-lg)",
          justifyContent: "space-between",
        }}
      >
        <Text textStyle="heading/dialog">{t("onboarding.loading")}</Text>
        <Button size="sm" variant="ghost" onClick={onSkip}>
          {t("onboarding.skip")}
        </Button>
      </header>
      <div style={{ flex: "1", padding: "var(--pstdio-space-xl)" }}>
        <HStack role="status" aria-label={t("onboarding.loading")} justify="center">
          <Spinner size="sm" />
        </HStack>
      </div>
    </>
  );
};
