import "@pstdio/ui/style.css";
import { Box, Button, ChakraProvider, Flex, HStack, Input, Stack, Table, Text } from "@chakra-ui/react";
import { accountEvents, createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { useWebviewScope } from "@pstdio/sdk/extensions/react";
import { Chip, DeleteConfirmationModal, psTheme, ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { SelectionInput } from "@pstdio/ui/param-editor";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { acknowledgeDeployedLaunch, deployedTemplateChoices, launchDeployedWorkspace } from "./deployed-launch";
import type { stopDeployedWorkspace } from "./deployed-machine";
import type { DeployedMachineRow, deployedMachinesCommands } from "./deployed-machines-commands";
import {
  type DeployedMachineFilters,
  deployedMachineFilterOptions,
  emptyDeployedMachineFilters,
  filterDeployedMachines,
} from "./deployed-machines-filters";
import { watchDeployedMachines } from "./deployed-refresh";
import { deployedMachinePageRef, deployedPageRef, workspaceMutationSignIn } from "./lab-navigation";
import { changed } from "./resources";
import { MonitoringError, type Translate } from "./workspace-monitoring-ui";

type TemplateChoices = Awaited<ReturnType<typeof deployedTemplateChoices.run>>;

type CommandDefinitions = typeof deployedMachinesCommands & {
  "deployed.template-choices": typeof deployedTemplateChoices;
  "deployed.machine-launch": typeof launchDeployedWorkspace;
  "deployed.machine-launch-acknowledge": typeof acknowledgeDeployedLaunch;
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
    <Box minW="9rem">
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
    </Box>
  );
}

interface LaunchIntent {
  template: string;
  name: string;
  requestId: string;
  expectedCloudSignIn: string;
}

const matchesLaunchIntent = (
  intent: LaunchIntent | undefined,
  template: string,
  name: string,
  expectedCloudSignIn: string,
): intent is LaunchIntent =>
  intent?.template === template && intent.name === name && intent.expectedCloudSignIn === expectedCloudSignIn;

function useWorkspaceLaunch(
  client: ReturnType<typeof createWebviewClient<CommandDefinitions>>,
  accountRevision: RefObject<number>,
  reload: RefObject<() => void>,
  setActionError: (message: string | undefined) => void,
) {
  const [templates, setTemplates] = useState<TemplateChoices>();
  const [launching, setLaunching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const launchInFlight = useRef(false);
  const templatesInFlight = useRef<number | undefined>(undefined);
  const [template, setTemplate] = useState("");
  const [name, setName] = useState("");

  const openLaunch = async () => {
    setLaunching(true);
    setActionError(undefined);
    const revision = accountRevision.current;
    if (templates || templatesInFlight.current === revision) return;
    templatesInFlight.current = revision;
    try {
      const choices = await client.commands["deployed.template-choices"]();
      if (revision !== accountRevision.current) return;
      setTemplates(choices);
      setTemplate(choices[0]?.value ?? "");
    } catch (failure) {
      if (revision === accountRevision.current) setActionError(message(failure));
    } finally {
      if (templatesInFlight.current === revision) templatesInFlight.current = undefined;
    }
  };

  const launchIntent = useRef<LaunchIntent | undefined>(undefined);
  const launch = async () => {
    const choice = templates?.find(({ value }) => template === value);
    if (!choice || launchInFlight.current) return;
    launchInFlight.current = true;
    setSubmitting(true);
    setActionError(undefined);
    const revision = accountRevision.current;
    try {
      const workspaceName = name.trim();
      const expected = choice.expectedCloudSignIn;
      const intent = launchIntent.current;
      const active = matchesLaunchIntent(intent, template, workspaceName, expected)
        ? intent
        : { template, name: workspaceName, requestId: crypto.randomUUID(), expectedCloudSignIn: expected };
      launchIntent.current = active;
      const receipt = await client.commands["deployed.machine-launch"](active);
      launchIntent.current = { ...active, requestId: receipt.requestId };
      if (revision !== accountRevision.current) return;
      await client.commands["deployed.machine-launch-acknowledge"]({
        ...active,
        requestId: receipt.requestId,
      });
      launchIntent.current = undefined;
      if (revision !== accountRevision.current) return;
      setLaunching(false);
      setName("");
      reload.current();
    } catch (failure) {
      if (revision === accountRevision.current) setActionError(message(failure));
    } finally {
      launchInFlight.current = false;
      setSubmitting(false);
    }
  };

  return {
    launching,
    submitting,
    templates,
    template,
    name,
    setTemplate,
    setName,
    setLaunching,
    openLaunch,
    launch,
  };
}

export default defineExtensionView({
  render(context) {
    const { host, mount, propsStore, t } = context;
    const client = createWebviewClient<CommandDefinitions>(host);
    const root = createRoot(mount);

    function AccountMachines() {
      const scope = useWebviewScope(client.queries);
      const [revision, setRevision] = useState(0);
      useEffect(() => client.events.subscribe(accountEvents.changed, () => setRevision((value) => value + 1)), []);
      return <MachinesView key={scope + revision} />;
    }

    function MachinesView() {
      const props = useSyncExternalStore(propsStore.subscribe, propsStore.get);
      const controller = props.resource;
      const [rows, setRows] = useState<DeployedMachineRow[]>();
      const [filters, setFilters] = useState(emptyDeployedMachineFilters);
      // A background read replaces only its own error, so an action error stays until dismissed.
      const [listError, setListError] = useState<string>();
      const [actionError, setActionError] = useState<string>();
      const accountRevision = useRef(0);
      const [pendingStop, setPendingStop] = useState<DeployedMachineRow>();
      const [stopError, setStopError] = useState<string>();
      const reload = useRef(() => {});
      const {
        launching,
        submitting,
        templates,
        template,
        name,
        setTemplate,
        setName,
        setLaunching,
        openLaunch,
        launch,
      } = useWorkspaceLaunch(client, accountRevision, reload, setActionError);

      // A controller list read takes seconds, while project events arrive every few seconds. A retained
      // query restarts on each of them and never settles, so read directly and coalesce changes into one
      // more read after the current one finishes.
      useEffect(() => {
        let active = true;
        let reading = false;
        let stale = false;
        const readOnce = async () => {
          const revision = accountRevision.current;
          try {
            const value = await client.commands["deployed.machines-list"]();
            if (!active || revision !== accountRevision.current) return;
            setRows(value.rows);
            setListError(undefined);
          } catch (failure) {
            if (active && revision === accountRevision.current) setListError(message(failure));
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
        const stopWatching = watchDeployedMachines(() => {
          if (!reading) reload.current();
        });
        const stopChanged = client.events.subscribe(changed, reload.current);
        const stopAutomation = client.events.subscribe(
          "pstdio.cloud-control.event.automation-run-changed",
          reload.current,
        );
        return () => {
          active = false;
          stopWatching();
          stopChanged();
          accountRevision.current++;
          stopAutomation();
        };
      }, []);

      const stop = async (row: DeployedMachineRow) => {
        setStopError(undefined);
        try {
          await client.commands["deployed.machine-stop"]({
            machineId: row.id,
            confirmed: true,
            expectedCloudSignIn: workspaceMutationSignIn(row.resource),
          });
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
        <Box h="100dvh" display="flex" flexDirection="column" minW="0" bg="bg" color="fg">
          <Stack p="md" gap="sm" flexShrink={0} borderBottomWidth="1px">
            <Flex justify="space-between" align="center" gap="sm" wrap="wrap">
              <Text textStyle="label/S/medium">{t("cloud-workspaces.machines", "Machines")}</Text>
              <HStack gap="xs">
                <Button size="xs" onClick={() => void openLaunch()}>
                  {t("cloud-workspaces.launch-workspace", "Launch workspace")}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => reload.current()}>
                  {t("cloud-workspaces.refresh", "Refresh")}
                </Button>
              </HStack>
            </Flex>
            {launching && (
              <HStack align="end" gap="xs" wrap="wrap">
                <Box minW="12rem">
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
                </Box>
                <Stack gap="2xs" minW="12rem">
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
                </Stack>
                <Button size="sm" disabled={!template || submitting} onClick={() => void launch()}>
                  {t("cloud-workspaces.launch", "Launch")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setLaunching(false)}>
                  {t("cloud-workspaces.cancel", "Cancel")}
                </Button>
              </HStack>
            )}
            <HStack gap="sm" wrap="wrap">
              <FilterSelect
                id="state"
                label={t("cloud-workspaces.state", "State")}
                value={filters.state ?? ""}
                options={options.states}
                t={t}
                onChange={(state) => setFilters((current) => ({ ...current, state: state || undefined }))}
              />
              <FilterSelect
                id="reason"
                label={t("cloud-workspaces.reason", "Reason")}
                value={filters.reason ?? ""}
                options={options.reasons.map((value) => ({ value, label: value }))}
                t={t}
                onChange={(reason) => setFilters((current) => ({ ...current, reason: reason || undefined }))}
              />
              <FilterSelect
                id="template"
                label={t("cloud-workspaces.template", "Template")}
                value={filters.template ?? ""}
                options={options.templates.map((value) => ({ value, label: value }))}
                t={t}
                onChange={(template) => setFilters((current) => ({ ...current, template: template || undefined }))}
              />
            </HStack>
          </Stack>
          <ScrollArea flex="1" minH="0">
            <Stack p="md" gap="md">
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
                <Text color="fg.muted">
                  {filtered
                    ? t("cloud-workspaces.monitoring-no-workspaces", "No workspaces match these filters.")
                    : t("cloud-workspaces.no-deployed-workspaces", "No workspaces on this controller.")}
                </Text>
              )}
              {visible.length > 0 && (
                <SimpleCard minW="0">
                  <SimpleCardBody>
                    <Box overflowX="auto">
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
                          {visible.map((row) => (
                            <Table.Row key={row.id}>
                              <Table.Cell>
                                <Button variant="plain" size="sm" px="0" onClick={() => open(row)}>
                                  {row.name}
                                </Button>
                              </Table.Cell>
                              <Table.Cell>{row.version ? `${row.template}@${row.version}` : row.template}</Table.Cell>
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
                                      setStopError(undefined);
                                      setPendingStop(row);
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
                    </Box>
                  </SimpleCardBody>
                </SimpleCard>
              )}
            </Stack>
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
            {stopError && <Text color="fg.error">{stopError}</Text>}
          </DeleteConfirmationModal>
        </Box>
      );
    }

    root.render(
      <ChakraProvider value={psTheme}>
        <AccountMachines />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
