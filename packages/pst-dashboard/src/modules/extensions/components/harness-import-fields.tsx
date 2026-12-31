import { Button, Stack, Text } from "@chakra-ui/react";
import type { NativeSessionPage } from "@pstdio/sdk/api";
import { SelectionInput } from "@pstdio/ui/param-editor";
import { useTranslation } from "react-i18next";

interface Props {
  name: string;
  sessions: NativeSessionPage["sessions"];
  selected: string[];
  busy: boolean;
  onChange: (value: string[]) => void;
  onSubmit: () => void;
}

export const HarnessImportFields = (props: Props) => {
  const { name, sessions, selected, busy, onChange, onSubmit } = props;
  const { t } = useTranslation("projects");
  return (
    <Stack gap="sm">
      <SelectionInput
        id="native-sessions"
        name={t("harnessImport.sessions")}
        description={name}
        defaultValue={selected}
        options={sessions.map((item) => ({
          id: item.agentSessionId,
          name: item.title || item.agentSessionId,
          description: item.updatedAt?.slice(0, 10) ?? item.agentSessionId.slice(0, 8),
        }))}
        placeholder={t("harnessImport.choose")}
        searchPlaceholder={t("harnessImport.search")}
        onChange={(_, value) => onChange(Array.isArray(value) ? value : [value])}
        disabled={busy}
        fullWidth
        multiSelect
        searchable
        allowCustomValues
      />
      <Text textStyle="label/XS" color="fg.muted">
        {t(sessions.length ? "harnessImport.hint" : "harnessImport.empty")}
      </Text>
      <Button size="sm" alignSelf="start" loading={busy} disabled={!selected.length} onClick={onSubmit}>
        {t("harnessImport.submit", { total: selected.length })}
      </Button>
    </Stack>
  );
};
