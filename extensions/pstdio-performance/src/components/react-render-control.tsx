import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { useId } from "react";
import { useTranslations } from "../translations";

export interface ReactRenderControlProps {
  state?: { supported: boolean; enabled: boolean; scope: "workbench" };
  pending?: boolean;
  onEnabledChange(enabled: boolean): void;
}

export const ReactRenderControl = (props: ReactRenderControlProps) => {
  const { state, pending, onEnabledChange } = props;
  const { t } = useTranslations();
  const switchId = useId();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <label className="performance-switch" htmlFor={switchId}>
        <Switch
          id={switchId}
          checked={state?.enabled ?? false}
          disabled={!state?.supported || pending}
          aria-busy={pending}
          onCheckedChange={onEnabledChange}
        >
          <SwitchThumb />
        </Switch>
        <span>{t("reactScan.highlight", "Highlight React renders")}</span>
      </label>
      {!state?.supported ? (
        <span className="performance-small performance-muted">
          {t("reactScan.unavailable", "React Scan is unavailable in this build.")}
        </span>
      ) : null}
    </div>
  );
};
