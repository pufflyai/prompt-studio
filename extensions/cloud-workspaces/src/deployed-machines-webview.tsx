import "@pstdio/ui/style.css";
import "./deployed-machines.css";
import { Button, ChakraProvider, Input, Table, Text } from "@chakra-ui/react";
import { createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { Chip, DeleteConfirmationModal, psTheme, ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { SelectionInput } from "@pstdio/ui/param-editor";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { deployedTemplateChoices, launchDeployedWorkspace } from "./deployed-launch";
import type { stopDeployedWorkspace } from "./deployed-machine";
import type { DeployedMachineRow, deployedMachinesCommands } from "./deployed-machines-commands";
import {
  type DeployedMachineFilters,
  deployedMachineFilterOptions,
  emptyDeployedMachineFilters,
  filterDeployedMachines,
} from "./deployed-machines-filters";
import { deployedMachinePageRef, deployedPageRef } from "./lab-navigation";
import { changed } from "./resources";
import { MonitoringError, type Translate } from "./workspace-monitoring-ui";

type CommandDefinitions = typeof deployedMachinesCommands & {
  "deployed.template-choices": typeof deployedTemplateChoices;
  "deployed.machine-launch": typeof launchDeployedWorkspace;
  "deployed.machine-stop": typeof stopDeployedWorkspace;
};

const message = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

interface FilterSelectProps {
  id: keyof DeployedMachineFilters;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  t: Translate;
  onChange(value: string): void;
}

function FilterSelect(props: FilterSelectProps) {
  const { id, label, value, options, t, onChange } = props;
  const all = t("cloud-workspaces.all", "All");
  return (
    <div style={{ minWidth: "9rem" }}>
      <SelectionInput
        id={id}
        name={label}
        description=""
        defaultValue={value}
        placeholder={all}
        options={[{ id: "", name: all }, ...options.map((option) => ({ id: option.value, name: option.label }))]}
        fullWidth
        onChange={(_id, next) => onChange(typeof next === "string" ? next : "")}
      />
    </div>
  );
}

function MachineFilters({
  filters,
  options,
  t,
  onChange,
}: {
  filters: DeployedMachineFilters;
  options: ReturnType<typeof deployedMachineFilterOptions>;
  t: Translate;
  onChange(id: keyof DeployedMachineFilters, value: string): void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
      <FilterSelect
        id="state"
        label={t("cloud-workspaces.state", "State")}
        value={filters.state ?? ""}
        options={options.states}
        t={t}
        onChange={(value) => onChange("state", value)}
      />
      <FilterSelect
        id="reason"
        label={t("cloud-workspaces.reason", "Reason")}
        value={filters.reason ?? ""}
        options={options.reasons.map((value) => ({ value, label: value }))}
        t={t}
        onChange={(value) => onChange("reason", value)}
      />
      <FilterSelect
        id="template"
        label={t("cloud-workspaces.template", "Template")}
        value={filters.template ?? ""}
        options={options.templates.map((value) => ({ value, label: value }))}
        t={t}
        onChange={(value) => onChange("template", value)}
      />
    </div>
  );
}

function MachinesTable({
  rows,
  t,
  createdAt,
  shutDown,
  open,
  onStop,
}: {
  rows: DeployedMachineRow[];
  t: Translate;
  createdAt: Intl.DateTimeFormat;
  shutDown: string;
  open(row: DeployedMachineRow): void;
  onStop(row: DeployedMachineRow): void;
}) {
  return (
    <SimpleCard style={{ minWidth: 0 }}>
      <SimpleCardBody>
        <div style={{ overflowX: "auto" }}>
          <Table.Root size="sm" aria-label={t("cloud-workspaces.machines", "Machines")}>
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeader>{t("cloud-workspaces.workspace", "Workspace")}</Table.ColumnHeader>
                <Table.ColumnHeader>{t("cloud-workspaces.template", "Template")}</Table.ColumnHeader>
                <Table.ColumnHeader>{t("cloud-workspaces.state", "State")}</Table.ColumnHeader>
                <Table.ColumnHeader>{t("cloud-workspaces.created-at", "Created at")}</Table.ColumnHeader>
                <Table.ColumnHeader>{t("cloud-workspaces.reason", "Reason")}</Table.ColumnHeader>
                <Table.ColumnHeader />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    <Button variant="plain" size="sm" px="0" onClick={() => open(row)}>
                      {row.name}
                    </Button>
                  </Table.Cell>
                  <Table.Cell>
                    {row.template}@{row.version}
                  </Table.Cell>
                  <Table.Cell>
                    <Chip>{row.status}</Chip>
                  </Table.Cell>
                  <Table.Cell whiteSpace="nowrap">{createdAt.format(new Date(row.createdAt))}</Table.Cell>
                  <Table.Cell>{row.reason || "—"}</Table.Cell>
                  <Table.Cell textAlign="end">
                    {row.canStop && (
                      <Button
                        size="xs"
                        variant="outline"
                        aria-label={`${shutDown} ${row.name}`}
                        onClick={() => {
                          onStop(row);
                        }}
                      >
                        {shutDown}
                      </Button>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
}

export default defineExtensionView({
  render(context) {
    const { host, mount, propsStore, t } = context;
    const client = createWebviewClient<CommandDefinitions>(host);
    const root = createRoot(mount);

    function MachinesView() {
      const props = useSyncExternalStore(propsStore.subscribe, propsStore.get);
      const controller = props.resource;
      const [rows, setRows] = useState<DeployedMachineRow[]>();
      const [templates, setTemplates] = useState<{ value: string; label: string }[]>();
      const [filters, setFilters] = useState(emptyDeployedMachineFilters);
      // A background read replaces only its own error, so an action error stays until dismissed.
      const [listError, setListError] = useState<string>();
      const [actionError, setActionError] = useState<string>();
      const [launching, setLaunching] = useState(false);
      const [submitting, setSubmitting] = useState(false);
      const launchInFlight = useRef(false);
      const templatesInFlight = useRef(false);
      const [template, setTemplate] = useState("");
      const [name, setName] = useState("");
      const [pendingStop, setPendingStop] = useState<DeployedMachineRow>();
      const [stopError, setStopError] = useState<string>();
      const reload = useRef(() => {});

      // A controller list read takes seconds, while project events arrive every few seconds. A retained
      // query restarts on each of them and never settles, so read directly and coalesce changes into one
      // more read after the current one finishes.
      useEffect(() => {
        let active = true;
        let reading = false;
        let stale = false;
        const readOnce = async () => {
          try {
            const value = await client.commands["deployed.machines-list"]();
            if (!active) return;
            setRows(value.rows);
            setListError(undefined);
          } catch (failure) {
            if (active) setListError(message(failure));
          }
        };
        const read = async () => {
          if (reading) {
            stale = true;
            return;
          }
          reading = true;
          do {
            stale = false;
            await readOnce();
          } while (stale && active);
          reading = false;
        };
        reload.current = () => void read();
        void read();
        const stopChanged = client.events.subscribe(changed, reload.current);
        const stopAutomation = client.events.subscribe(
          "pocketcoder.pocketcoder.event.automation-run-changed",
          reload.current,
        );
        return () => {
          active = false;
          stopChanged();
          stopAutomation();
        };
      }, []);

      const openLaunch = async () => {
        setLaunching(true);
        setActionError(undefined);
        if (templates || templatesInFlight.current) return;
        templatesInFlight.current = true;
        try {
          const choices = await client.commands["deployed.template-choices"]();
          setTemplates(choices);
          setTemplate(choices[0]?.value ?? "");
        } catch (failure) {
          setActionError(message(failure));
        } finally {
          templatesInFlight.current = false;
        }
      };

      const launch = async () => {
        if (!template || launchInFlight.current) return;
        launchInFlight.current = true;
        setSubmitting(true);
        setActionError(undefined);
        try {
          await client.commands["deployed.machine-launch"]({ template, name: name.trim() || undefined });
          setLaunching(false);
          setName("");
          reload.current();
        } catch (failure) {
          setActionError(message(failure));
        } finally {
          launchInFlight.current = false;
          setSubmitting(false);
        }
      };

      const stop = async (row: DeployedMachineRow) => {
        setStopError(undefined);
        try {
          await client.commands["deployed.machine-stop"]({ machineId: row.id, confirmed: true });
        } catch (failure) {
          // The confirmation stays open, so the failure is shown inside it.
          setStopError(message(failure));
          throw failure;
        }
        reload.current();
      };

      const options = deployedMachineFilterOptions(rows ?? [], filters);
      const visible = filterDeployedMachines(rows ?? [], filters);
      const filtered = Boolean(filters.state || filters.reason || filters.template);
      const parent = controller ? { kind: "page" as const, page: deployedPageRef, resource: controller } : undefined;
      const createdAt = new Intl.DateTimeFormat(context.locale, { dateStyle: "medium", timeStyle: "short" });
      const shutDown = t("cloud-workspaces.shut-down-workspace", "Shut down");

      const open = (row: DeployedMachineRow) =>
        void client.navigation
          .open({
            kind: "page",
            page: deployedMachinePageRef,
            resource: row.resource,
            ...(parent ? { parent } : {}),
          })
          .catch((failure) => setActionError(message(failure)));

      return (
        <div className="deployed-machines">
          <div className="deployed-machines-header">
            <div className="deployed-machines-heading">
              <Text textStyle="label/S/medium">{t("cloud-workspaces.machines", "Machines")}</Text>
              <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                <Button size="xs" onClick={() => void openLaunch()}>
                  {t("cloud-workspaces.launch-workspace", "Launch workspace")}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => reload.current()}>
                  {t("cloud-workspaces.refresh", "Refresh")}
                </Button>
              </div>
            </div>
            {launching && (
              <div style={{ display: "flex", alignItems: "end", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
                <div style={{ minWidth: "12rem" }}>
                  <SelectionInput
                    id="template"
                    name={t("cloud-workspaces.template", "Template")}
                    description=""
                    defaultValue={template}
                    options={(templates ?? []).map((choice) => ({ id: choice.value, name: choice.label }))}
                    searchable
                    fullWidth
                    onChange={(_id, next) => setTemplate(typeof next === "string" ? next : "")}
                  />
                </div>
                <div
                  style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)", minWidth: "12rem" }}
                >
                  <Text textStyle="label/XS" color="fg.muted">
                    {t("cloud-workspaces.workspace-name", "Workspace name")}
                  </Text>
                  <Input
                    size="sm"
                    value={name}
                    aria-label={t("cloud-workspaces.workspace-name", "Workspace name")}
                    placeholder={t("cloud-workspaces.workspace-name-optional", "Optional")}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <Button size="sm" disabled={!template || submitting} onClick={() => void launch()}>
                  {t("cloud-workspaces.launch", "Launch")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setLaunching(false)}>
                  {t("cloud-workspaces.cancel", "Cancel")}
                </Button>
              </div>
            )}
            <MachineFilters
              filters={filters}
              options={options}
              t={t}
              onChange={(id, value) => setFilters((current) => ({ ...current, [id]: value || undefined }))}
            />
          </div>
          <ScrollArea flex="1" minH="0">
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                padding: "var(--pstdio-space-xl)",
                gap: "var(--pstdio-space-xl)",
              }}
            >
              {actionError && <MonitoringError message={actionError} t={t} dismiss={() => setActionError(undefined)} />}
              {listError && (
                <MonitoringError
                  message={listError}
                  t={t}
                  retry={() => reload.current()}
                  dismiss={() => setListError(undefined)}
                />
              )}
              {!listError && !rows && (
                <Text role="status" color="fg.muted">
                  {t("cloud-workspaces.machines-loading", "Loading machines…")}
                </Text>
              )}
              {rows && visible.length === 0 && (
                <p style={{ color: "var(--ui-muted-foreground)" }}>
                  {filtered
                    ? t("cloud-workspaces.monitoring-no-workspaces", "No workspaces match these filters.")
                    : t("cloud-workspaces.no-deployed-workspaces", "No workspaces on this controller.")}
                </p>
              )}
              {visible.length > 0 && (
                <MachinesTable
                  rows={visible}
                  t={t}
                  createdAt={createdAt}
                  shutDown={shutDown}
                  open={open}
                  onStop={(row) => {
                    setStopError(undefined);
                    setPendingStop(row);
                  }}
                />
              )}
            </div>
          </ScrollArea>
          <DeleteConfirmationModal
            open={Boolean(pendingStop)}
            onClose={() => setPendingStop(undefined)}
            headline={t("cloud-workspaces.shut-down-workspace-title", "Shut down workspace?")}
            buttonText={shutDown}
            notificationText={t(
              "cloud-workspaces.shut-down-workspace-description",
              "This stops the workspace and any app or test running inside it.",
            )}
            onDelete={async () => {
              if (pendingStop) await stop(pendingStop);
            }}
          >
            {stopError && <p style={{ color: "var(--pstdio-fg-error)" }}>{stopError}</p>}
          </DeleteConfirmationModal>
        </div>
      );
    }

    root.render(
      <ChakraProvider value={psTheme}>
        <MachinesView />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
