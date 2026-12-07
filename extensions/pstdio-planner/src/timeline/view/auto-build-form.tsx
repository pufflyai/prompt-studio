import type { ExtensionHarnessInput, GuestHost, ViewFilterGroup } from "@pstdio/sdk/extensions";
import { Checkbox, ScrollArea } from "@pstdio/ui";
import { CollectionFilter } from "@pstdio/ui/collection-view";
import { buildFilterCategories } from "@pstdio/ui/kanban-renderer";
import { LazyMarkdownEditor } from "@pstdio/ui/rich-text";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { SupervisorModelField } from "./supervisor-model-field";
import type { timelineQueryData } from "./timeline-query";
import "./planner-timeline.css";

export interface AutoBuildFormProps {
  prompt: string;
  eligible: ViewFilterGroup;
  supervisorModel?: ExtensionHarnessInput;
  host: GuestHost;
  requireMergedDependencies: boolean;
  data: ReturnType<typeof timelineQueryData>;
  saving: boolean;
  error?: string;
  onEnable: (
    prompt: string,
    requireMergedDependencies: boolean,
    eligible: ViewFilterGroup,
    supervisorModel?: ExtensionHarnessInput,
  ) => Promise<boolean>;
  onClose: () => void;
  t: (key: string, fallback?: string) => string;
}

export function AutoBuildForm(props: AutoBuildFormProps) {
  const {
    prompt: initialPrompt,
    eligible: initialEligible,
    supervisorModel: initialModel,
    host,
    requireMergedDependencies: initialRequireMerged,
    data,
    saving,
    error,
    onEnable,
    onClose,
    t,
  } = props;
  const [prompt, setPrompt] = useState(initialPrompt);
  const [supervisorModel, setSupervisorModel] = useState(initialModel);
  const [eligible, setEligible] = useState(initialEligible);
  const [requireMergedDependencies, setRequireMerged] = useState(initialRequireMerged);
  const categories = buildFilterCategories(data.attributes, data.rows);
  const eligibleLabel = t("timeline.autoBuild.eligible", "Eligible tickets");
  const save = async () => {
    if (await onEnable(prompt, requireMergedDependencies, eligible, supervisorModel)) onClose();
  };
  return (
    <>
      <div style={{ flex: "1", minHeight: 0, padding: 0 }}>
        <ScrollArea style={{ height: "100%" }} contentProps={{ style: { paddingBlock: "var(--pstdio-space-md)" } }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--pstdio-space-md, 0.5rem)",
                paddingInline: "var(--pstdio-space-2xl)",
              }}
            >
              <LazyMarkdownEditor
                autoFocus
                defaultState={prompt}
                isEditable={!saving}
                placeholder={t("timeline.autoBuild.prompt", "Describe the work to build…")}
                onChange={setPrompt}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 0, paddingInline: "var(--pstdio-space-lg)" }}>
              <SupervisorModelField
                host={host}
                value={supervisorModel}
                onChange={setSupervisorModel}
                disabled={saving}
                label={t("timeline.autoBuild.supervisorModel", "Supervisor model")}
              />
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--pstdio-space-xl)",
                paddingInline: "var(--pstdio-space-2xl)",
              }}
            >
              <fieldset className="planner-auto-build-form-group">
                <legend className="planner-timeline-label">{eligibleLabel}</legend>
                <CollectionFilter
                  filter={eligible}
                  onFilterChange={(filter) => !saving && setEligible(filter)}
                  itemLabel="Ticket"
                  fields={data.attributes}
                  optionsFor={(field) => categories.find(({ id }) => id === field.id)?.options ?? []}
                />
              </fieldset>
              <Checkbox
                size="sm"
                checked={requireMergedDependencies}
                disabled={saving}
                onCheckedChange={({ checked }) => setRequireMerged(checked === true)}
              >
                {t("timeline.autoBuild.requireMerged", "Require merged dependencies")}
              </Checkbox>
              {error ? (
                <p role="alert" className="planner-timeline-error">
                  {error}
                </p>
              ) : null}
            </div>
          </div>
        </ScrollArea>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "end",
          gap: "var(--pstdio-space-lg)",
          padding: "var(--pstdio-space-xl)",
          flexShrink: "0",
        }}
      >
        <Button data-size="sm" data-variant="outline" onClick={onClose} disabled={saving}>
          {t("timeline.autoBuild.cancel", "Cancel")}
        </Button>
        <Button
          data-size="sm"
          data-variant="solid"
          onClick={() => void save()}
          aria-busy={saving || undefined}
          disabled={saving || !prompt.trim()}
        >
          {t("timeline.autoBuild.start", "Auto Build")}
        </Button>
      </div>
    </>
  );
}
