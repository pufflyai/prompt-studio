import { DeleteConfirmationModal } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import type { MarketplaceReplacement } from "./extension-actions";
import { SourceSummary } from "./install-source";

interface ExtensionReplacementConfirmationProps {
  replacement: MarketplaceReplacement | null;
  onClose: () => void;
}
export const ExtensionReplacementConfirmation = (props: ExtensionReplacementConfirmationProps) => {
  const { replacement, onClose } = props;
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel" });
  const target = replacement?.target;
  const switching = target?.existing?.switchOnly;
  return (
    <DeleteConfirmationModal
      open={replacement !== null}
      headline={
        switching ? t("install.switch", "Switch extension source?") : t("replace.title", { name: replacement?.name })
      }
      notificationText={target ? undefined : t("replace.message")}
      buttonText={switching ? t("install.confirmSwitch", "Switch") : t("replace.action")}
      onClose={onClose}
      onDelete={() => void replacement?.retry()}
    >
      {target && <SourceSummary review={{ source: { kind: "catalog" }, target }} />}
    </DeleteConfirmationModal>
  );
};
