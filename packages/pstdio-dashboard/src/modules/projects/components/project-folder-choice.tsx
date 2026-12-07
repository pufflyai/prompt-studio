import { Radio, RadioGroup } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useTranslation } from "react-i18next";
import { BusyButton } from "../../../shared/components/busy-button";

export type ProjectFolderMethod = "clone" | "existing";

export interface ProjectFolderChoiceProps {
  projectName: string;
  /** The project's recorded git remote. Without one, only an existing folder can be chosen. */
  gitRemote: string | null;
  method: ProjectFolderMethod;
  clonePath: string;
  pending: boolean;
  blocked?: boolean;
  error?: string;
  onMethodChange: (method: ProjectFolderMethod) => void;
  onClonePathChange: (path: string) => void;
  onBrowse: () => void;
  onNotNow: () => void;
  onContinue: () => void;
}

export const ProjectFolderChoice = (props: ProjectFolderChoiceProps) => {
  const {
    projectName,
    gitRemote,
    method,
    clonePath,
    pending,
    blocked,
    error,
    onMethodChange,
    onClonePathChange,
    onBrowse,
    onNotNow,
    onContinue,
  } = props;
  const { t } = useTranslation("projects");
  const cloning = method === "clone";
  return (
    <>
      <header className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <h2>{t("folder.title", { name: projectName })}</h2>
        <p className="dashboard-text-small dashboard-text-muted">{t("folder.description")}</p>
      </header>
      <div className="dashboard-dialog-body">
        <RadioGroup value={method} onValueChange={(details) => onMethodChange(details.value as ProjectFolderMethod)}>
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
            {gitRemote ? (
              <div
                className="dashboard-option-card"
                style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}
              >
                <Radio value="clone">{t("folder.clone", { remote: gitRemote })}</Radio>
                <div
                  className="dashboard-row"
                  style={{ gap: "var(--pstdio-space-md)", paddingInlineStart: "var(--pstdio-space-2xl)" }}
                >
                  <SdkInput
                    data-size="xs"
                    aria-label={t("folder.clonePath")}
                    value={clonePath}
                    disabled={!cloning}
                    onChange={(event) => onClonePathChange(event.target.value)}
                  />
                  <SdkButton data-variant="outline" data-size="xs" disabled={!cloning} onClick={onBrowse}>
                    {t("folder.browse")}
                  </SdkButton>
                </div>
              </div>
            ) : null}
            <div
              className="dashboard-option-card"
              style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}
            >
              <Radio value="existing">{t("folder.existing")}</Radio>
              <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--pstdio-fg-disabled)" }}>
                {gitRemote ? t("folder.existingHint") : t("folder.existingHintNoRemote")}
              </p>
            </div>
          </div>
        </RadioGroup>
        {error ? (
          <p
            role="alert"
            className="dashboard-text-small"
            style={{ marginTop: "var(--pstdio-space-lg)", fontWeight: 400, color: "var(--pstdio-fg-error)" }}
          >
            {error}
          </p>
        ) : null}
      </div>
      <footer className="dashboard-dialog-footer">
        <SdkButton data-variant="outline" data-size="sm" onClick={onNotNow}>
          {t("folder.notNow")}
        </SdkButton>
        <BusyButton
          disabled={blocked || (cloning && !clonePath.trim())}
          onClick={onContinue}
          data-size="sm"
          data-variant="solid"
          busy={pending}
        >
          {cloning ? t("folder.cloneAndContinue") : t("folder.chooseFolder")}
        </BusyButton>
      </footer>
    </>
  );
};
