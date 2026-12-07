import { InputGroup, Input as SdkInput } from "@ui-sdk/react/input";
import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ExtensionFilters } from "./extension-filters";

interface ExtensionsPanelHeaderProps {
  searchId?: string;
  searchRef?: (node: HTMLInputElement | null) => void;
  filters: ExtensionFilters;
  onFiltersChange: (filters: ExtensionFilters) => void;
  upgrade: ReactNode;
}

export const ExtensionsPanelHeader = ({
  searchId,
  searchRef,
  filters,
  onFiltersChange,
  upgrade,
}: ExtensionsPanelHeaderProps) => {
  const { t } = useTranslation("projects");
  const key = "projectSettings.extensionsPanel";
  return (
    <div
      className="dashboard-row"
      style={{ gap: "var(--pstdio-space-lg)", width: "100%", minWidth: 0, justifyContent: "end" }}
    >
      {upgrade}
      <InputGroup style={{ width: "16rem", minWidth: "4rem", maxWidth: "100%" }}>
        <Search aria-hidden="true" style={{ width: 14, height: 14, flexShrink: 0 }} />
        <SdkInput
          id={searchId}
          ref={searchRef}
          data-size="xs"
          value={filters.search}
          placeholder={t(`${key}.searchPlaceholder`)}
          aria-label={t(`${key}.searchPlaceholder`)}
          data-testid="extensions-search"
          onChange={(event) => onFiltersChange({ ...filters, search: event.target.value })}
        />
      </InputGroup>
    </div>
  );
};

export const ExtensionsColumnHeader = () => {
  const { t } = useTranslation("projects");
  const key = "projectSettings.extensionsPanel";
  return (
    <div className="extension-list-columns">
      <p className="dashboard-label-caption" style={{ fontWeight: 500, flex: "1" }}>
        {t(`${key}.columns.extension`)}
      </p>
      <div className="extension-list-extra">
        <p className="dashboard-label-caption" style={{ fontWeight: 500, width: "calc(var(--ui-spacing) * 28)" }}>
          {t(`${key}.author.label`)}
        </p>
        <p className="dashboard-label-caption" style={{ fontWeight: 500, width: "calc(var(--ui-spacing) * 28)" }}>
          {t(`${key}.scope.label`)}
        </p>
        <p
          className="dashboard-label-caption"
          style={{ fontWeight: 500, width: "calc(var(--ui-spacing) * 16)", textAlign: "end" }}
        >
          {t(`${key}.columns.enabled`)}
        </p>
      </div>
    </div>
  );
};
