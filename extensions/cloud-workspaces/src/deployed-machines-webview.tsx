import "./deployed-machines.css";
import { createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import {
  Select,
  SelectContent,
  SelectInput,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { ChevronDown } from "lucide-react";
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
import { MonitoringError, MonitoringScrollArea, type Translate } from "./workspace-monitoring-ui";

type CommandDefinitions = typeof deployedMachinesCommands & {
  "deployed.template-choices": typeof deployedTemplateChoices;
  "deployed.machine-launch": typeof launchDeployedWorkspace;
  "deployed.machine-stop": typeof stopDeployedWorkspace;
};

const message = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

interface MachineChoiceProps {
  label: string;
  placeholder?: string;
  value: string;
  options: { value: string; label: string }[];
  searchLabel?: string;
  onChange(value: string): void;
}

function MachineChoice({ label, placeholder, value, options, searchLabel, onChange }: MachineChoiceProps) {
  return (
    <Select value={value || null} items={options} onValueChange={(next) => onChange(next ?? "")}>
      <div className="deployed-machine-field">
        <SelectLabel>{label}</SelectLabel>
        <SelectTrigger data-size="sm">
          <SelectValue placeholder={placeholder} />
          <ChevronDown size={14} aria-hidden />
        </SelectTrigger>
      </div>
      <SelectContent alignItemWithTrigger={false}>
        {searchLabel && <SelectInput aria-label={searchLabel} placeholder={searchLabel} />}
        <SelectList />
      </SelectContent>
    </Select>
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
  const all = t("cloud-workspaces.all", "All");
  const allChoices = (choices: { value: string; label: string }[]) => [{ value: "", label: all }, ...choices];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
      <MachineChoice
        placeholder={all}
        label={t("cloud-workspaces.state", "State")}
        value={filters.state ?? ""}
        options={allChoices(options.states)}
        onChange={(value) => onChange("state", value)}
      />
      <MachineChoice
        placeholder={all}
        label={t("cloud-workspaces.reason", "Reason")}
        value={filters.reason ?? ""}
        options={allChoices(options.reasons.map((value) => ({ value, label: value })))}
        onChange={(value) => onChange("reason", value)}
      />
      <MachineChoice
        placeholder={all}
        label={t("cloud-workspaces.template", "Template")}
        value={filters.template ?? ""}
        options={allChoices(options.templates.map((value) => ({ value, label: value })))}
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
  onStop(row: DeployedMachineRow, trigger: HTMLElement): void;
}) {
  return (
    <div className="workspace-monitoring-card deployed-machines-table-scroll">
      <table className="deployed-machines-table" aria-label={t("cloud-workspaces.machines", "Machines")}>
        <thead>
          <tr>
            <th scope="col">{t("cloud-workspaces.workspace", "Workspace")}</th>
            <th scope="col">{t("cloud-workspaces.template", "Template")}</th>
            <th scope="col">{t("cloud-workspaces.state", "State")}</th>
            <th scope="col">{t("cloud-workspaces.created-at", "Created at")}</th>
            <th scope="col">{t("cloud-workspaces.reason", "Reason")}</th>
            <th scope="col" aria-label={shutDown} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <Button data-variant="ghost" data-size="sm" className="deployed-machine-link" onClick={() => open(row)}>
                  {row.name}
                </Button>
              </td>
              <td>
                {row.template}@{row.version}
              </td>
              <td>
                <span className="deployed-machine-status">{row.status}</span>
              </td>
              <td className="deployed-machine-created">{createdAt.format(new Date(row.createdAt))}</td>
              <td>{row.reason || "—"}</td>
              <td className="deployed-machine-actions">
                {row.canStop && (
                  <Button
                    data-size="xs"
                    data-variant="outline"
                    aria-label={`${shutDown} ${row.name}`}
                    onClick={(event) => onStop(row, event.currentTarget)}
                  >
                    {shutDown}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
      const stopTrigger = useRef<HTMLElement>(null);
      const refreshButton = useRef<HTMLButtonElement>(null);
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
              <h1>{t("cloud-workspaces.machines", "Machines")}</h1>
              <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                <Button data-size="xs" onClick={() => void openLaunch()}>
                  {t("cloud-workspaces.launch-workspace", "Launch workspace")}
                </Button>
                <Button ref={refreshButton} data-size="xs" data-variant="ghost" onClick={() => reload.current()}>
                  {t("cloud-workspaces.refresh", "Refresh")}
                </Button>
              </div>
            </div>
            {launching && (
              <div style={{ display: "flex", alignItems: "end", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
                <div style={{ minWidth: "12rem" }}>
                  <MachineChoice
                    label={t("cloud-workspaces.template", "Template")}
                    value={template}
                    options={templates ?? []}
                    searchLabel={t("cloud-workspaces.template", "Template")}
                    onChange={setTemplate}
                  />
                </div>
                <div
                  style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)", minWidth: "12rem" }}
                >
                  <label className="workspace-monitoring-label" htmlFor="deployed-machine-name">
                    {t("cloud-workspaces.workspace-name", "Workspace name")}
                  </label>
                  <Input
                    id="deployed-machine-name"
                    data-size="sm"
                    value={name}
                    aria-label={t("cloud-workspaces.workspace-name", "Workspace name")}
                    placeholder={t("cloud-workspaces.workspace-name-optional", "Optional")}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <Button data-size="sm" disabled={!template || submitting} onClick={() => void launch()}>
                  {t("cloud-workspaces.launch", "Launch")}
                </Button>
                <Button data-size="sm" data-variant="ghost" onClick={() => setLaunching(false)}>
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
          <MonitoringScrollArea>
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
                <p role="status" className="workspace-monitoring-label">
                  {t("cloud-workspaces.machines-loading", "Loading machines…")}
                </p>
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
                  onStop={(row, trigger) => {
                    stopTrigger.current = trigger;
                    setStopError(undefined);
                    setPendingStop(row);
                  }}
                />
              )}
            </div>
          </MonitoringScrollArea>
          <AlertDialog
            open={Boolean(pendingStop)}
            onOpenChange={(open) => {
              if (!open) setPendingStop(undefined);
            }}
          >
            <AlertDialogBackdrop />
            <AlertDialogContent
              finalFocus={() => (stopTrigger.current?.isConnected ? stopTrigger.current : refreshButton.current)}
            >
              <AlertDialogTitle>
                {t("cloud-workspaces.shut-down-workspace-title", "Shut down workspace?")}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t(
                  "cloud-workspaces.shut-down-workspace-description",
                  "This stops the workspace and any app or test running inside it.",
                )}
              </AlertDialogDescription>
              {stopError && (
                <p role="alert" className="deployed-machine-stop-error">
                  {stopError}
                </p>
              )}
              <div className="deployed-machine-confirm-actions">
                <AlertDialogClose data-variant="ghost">{t("cloud-workspaces.cancel", "Cancel")}</AlertDialogClose>
                <AlertDialogClose
                  data-variant="destructive"
                  action={async () => {
                    if (pendingStop) await stop(pendingStop);
                  }}
                >
                  {shutDown}
                </AlertDialogClose>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      );
    }

    root.render(<MachinesView />);
    return () => root.unmount();
  },
});
