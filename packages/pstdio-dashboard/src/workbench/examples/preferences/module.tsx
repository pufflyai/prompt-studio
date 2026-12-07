import { Grid } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import type {
  PreferencePropertySchema,
  PreferenceSchemaContribution,
  PreferenceScopeRef,
  PreferenceValue,
  WorkbenchModuleContribution,
  WorkbenchPanelRenderInput,
} from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";

const preferencesWidgetId = "preferences.schemas";
const densityPreferenceName = "preferences.example.editorDensity";
const defaultRegionPreferenceName = "preferences.example.defaultOpenRegion";
const userScope = { scope: "user" } satisfies PreferenceScopeRef;
const projectScope = { scope: "project", scopeId: "preview-project" } satisfies PreferenceScopeRef;
const preferenceNames = [densityPreferenceName, defaultRegionPreferenceName] as const;
const preferenceSchema = {
  properties: {
    [densityPreferenceName]: {
      type: "string",
      enum: ["comfortable", "compact"],
      default: "comfortable",
      scope: "user",
      description: "Controls the preferred editor density.",
    },
    [defaultRegionPreferenceName]: {
      type: "string",
      enum: ["main", "secondary", "main-right-menu"],
      default: "main",
      scope: "project",
      description: "Controls where new resource views open in this project.",
    },
  },
} satisfies PreferenceSchemaContribution;
const densityOptions = [
  { value: "comfortable", label: "Comfortable", icon: "PanelTop" },
  { value: "compact", label: "Compact", icon: "Rows3" },
] as const;
const defaultRegionOptions = [
  { value: "main", label: "Main", icon: "PanelTop" },
  { value: "secondary", label: "Bottom", icon: "PanelBottom" },
  { value: "main-right-menu", label: "Right", icon: "PanelRight" },
] as const;
const editorFiles = ["README.md", "extension.ts", "package.json"];
const formatPreferenceValue = (value: PreferenceValue | undefined) => String(value ?? "unset");
const SchemaRow = (props: { name: string; schema: PreferencePropertySchema }) => {
  const { name, schema } = props;
  return (
    <div
      style={{
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
        padding: "var(--pstdio-space-xl)",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "var(--pstdio-space-lg)" }}>
        <WorkbenchIcon name="Settings2" size={16} style={{ marginTop: 2 }} color="fg.muted" />
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", minWidth: 0, flex: "1" }}>
          <code style={{ width: "fit-content", maxWidth: "100%", overflowWrap: "anywhere" }}>{name}</code>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
            <Badge tone="primary">{schema.scope}</Badge>
            <Badge tone="primary">{schema.type}</Badge>
            <Badge tone="primary">default {formatPreferenceValue(schema.default)}</Badge>
          </div>
          <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
            {schema.description}
          </p>
          <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
            {schema.scope === "user"
              ? "The same value follows the user across projects."
              : "Each project stores its own value."}
          </p>
        </div>
      </div>
    </div>
  );
};
const PreferenceOptionButton = (props: { icon: string; label: string; onClick: () => void; selected: boolean }) => {
  const { icon, label, onClick, selected } = props;
  return (
    <SdkButton aria-pressed={selected} onClick={onClick} data-size="sm" data-variant={selected ? "solid" : "outline"}>
      <WorkbenchIcon name={icon} />
      {label}
    </SdkButton>
  );
};
const PreferenceSchemasPanel = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const schemas = useWorkbenchStore(input.workbench.preferences.store, (state) => state.schemas);
  const [revision, setRevision] = useState(0);
  const density = input.workbench.preferences.getValue(densityPreferenceName, userScope);
  const defaultRegion = input.workbench.preferences.getValue(defaultRegionPreferenceName, projectScope);
  const setPreference = (name: string, value: PreferenceValue, scope: PreferenceScopeRef) => {
    input.workbench.preferences.setValue(name, value, scope);
    setRevision((current) => current + 1);
  };
  return (
    <ScrollArea
      h="full"
      minH="0"
      data-preference-revision={revision}
      contentProps={{ p: "lg", display: "flex", flexDirection: "column", gap: "lg" }}
    >
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
          Declare a setting once
        </p>
        <p
          className="dashboard-text-small"
          style={{ fontWeight: 400, color: "var(--ui-muted-foreground)", maxWidth: "760px" }}
        >
          A preference is a named setting that feature code can read. Its schema tells the workbench which values are
          allowed, which value to use by default, and where to save a user's choice.
        </p>
      </div>

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-body" style={{ fontWeight: 600 }}>
          1. The module declares the contract
        </p>
        <Grid templateColumns={{ base: "1fr", lg: "repeat(2, minmax(0, 1fr))" }} gap="md">
          {preferenceNames.map((name) => (
            <SchemaRow key={name} name={name} schema={schemas[name] ?? preferenceSchema.properties[name]!} />
          ))}
        </Grid>
      </div>

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-body" style={{ fontWeight: 600 }}>
          2. The settings UI writes values
        </p>
        <Grid templateColumns={{ base: "1fr", lg: "repeat(2, minmax(0, 1fr))" }} gap="md">
          <div
            style={{
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
              padding: "var(--pstdio-space-xl)",
            }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
              <div
                className="dashboard-row"
                style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between", flexWrap: "wrap" }}
              >
                <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
                  Editor density
                </p>
                <Badge tone="primary">saved for user</Badge>
              </div>
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
                {densityOptions.map((option) => (
                  <PreferenceOptionButton
                    key={option.value}
                    icon={option.icon}
                    label={option.label}
                    selected={density === option.value}
                    onClick={() => setPreference(densityPreferenceName, option.value, userScope)}
                  />
                ))}
              </div>
            </div>
          </div>

          <div
            style={{
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
              padding: "var(--pstdio-space-xl)",
            }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
              <div
                className="dashboard-row"
                style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between", flexWrap: "wrap" }}
              >
                <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
                  Default open region
                </p>
                <Badge tone="primary">saved for this project</Badge>
              </div>
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
                {defaultRegionOptions.map((option) => (
                  <PreferenceOptionButton
                    key={option.value}
                    icon={option.icon}
                    label={option.label}
                    selected={defaultRegion === option.value}
                    onClick={() => setPreference(defaultRegionPreferenceName, option.value, projectScope)}
                  />
                ))}
              </div>
            </div>
          </div>
        </Grid>
      </div>

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-body" style={{ fontWeight: 600 }}>
          3. Features read the current values
        </p>
        <Grid templateColumns={{ base: "1fr", lg: "repeat(2, minmax(0, 1fr))" }} gap="md">
          <div
            style={{
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
              padding: "var(--pstdio-space-xl)",
            }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
                <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
                  Editor preview
                </p>
                <code>{formatPreferenceValue(density)}</code>
              </div>
              <div
                className="dashboard-stack"
                style={{ gap: density === "compact" ? "var(--pstdio-space-xs)" : "var(--pstdio-space-lg)" }}
              >
                {editorFiles.map((file) => (
                  <div
                    key={file}
                    style={{
                      borderWidth: "1px",
                      borderStyle: "solid",
                      borderColor: "var(--pstdio-border-subtle)",
                      paddingInline: "var(--pstdio-space-lg)",
                      paddingBlock: "var(--pstdio-space-md)",
                    }}
                  >
                    <p className="dashboard-text-small" style={{ fontWeight: 400 }}>
                      {file}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div
            style={{
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
              padding: "var(--pstdio-space-xl)",
            }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
                <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
                  New resources open in
                </p>
                <code>{formatPreferenceValue(defaultRegion)}</code>
              </div>
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
                {defaultRegionOptions.map((option) => (
                  <Badge key={option.value} tone={defaultRegion === option.value ? "primary" : "neutral"}>
                    {option.label}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </Grid>
      </div>
    </ScrollArea>
  );
};
export const createPreferenceSchemasExampleModule = (): WorkbenchModuleContribution => ({
  id: "preferences-example",
  activate(ctx) {
    ctx.preferences.registerSchema(preferenceSchema);
    ctx.views.registerView({
      id: preferencesWidgetId,
      title: "Preference schemas",
      body: { kind: "react", render: (input) => <PreferenceSchemasPanel input={input} /> },
    });
    ctx.shellPlacements.registerPlacement({
      id: preferencesWidgetId,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: preferencesWidgetId,
        },
      },
      region: "main",
    });
  },
});
