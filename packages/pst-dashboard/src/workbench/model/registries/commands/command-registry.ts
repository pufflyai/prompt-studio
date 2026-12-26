import type { PlacementIdentity, SlotInvocationContext } from "@pstdio/sdk/extensions";
import { type ContextKeyService, matchesContextExpression } from "../../shared/context/context-key-service";
import { canonicalRegistryId } from "../../shared/contributions/identity-aliases";
import {
  byContributionPriority,
  type ContributionMetadata,
  normalizeContributionMetadata,
  type RegisteredContributionMetadata,
} from "../../shared/contributions/metadata";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";
import type { WorkbenchPanelRegion } from "../layout/layout-types";
import type { MainAddNavigation } from "../navigation/navigation-registry";
import { type ResourceRef, scopeWorkbenchResourceContextValues } from "../resources/resource-registry";

export interface WorkbenchCommandExecutionError {
  commandId: string;
  args: unknown;
  error: unknown;
}

export type WorkbenchCommandExecutionErrorListener = (event: WorkbenchCommandExecutionError) => void;

export interface WorkbenchCommandExecutionContext {
  projectId?: string;
  slot?: SlotInvocationContext<Record<string, unknown>>;
  /** Called after a tracked write takes ownership of the submitted draft. */
  onAdmitted?(): void;
  /** Exact registration approved by submitting a host-rendered Settings form. */
  settingsSubmission?: { extensionId: string; registration: RegisteredCommand };
  removalVersion?: number;
  /** Host-owned guard retained while a command or its parameter dialog is pending. */
  isViewerCurrent?(): boolean;
  placement?: PlacementIdentity;
  resource?: ResourceRef;
  signal?: AbortSignal;
  source?: "panel-add";
  mainAdd?: MainAddNavigation;
  /** Panel chosen by the caller for newly created tabs. */
  region?: WorkbenchPanelRegion;
}

export interface CommandParamOption {
  label: string;
  value: string;
  icon?: string;
}

export interface CommandParamOptionSource {
  commandId: string;
  valueField: string;
  labelField: string;
  params?: Record<string, unknown>;
}

export interface CommandParamDescriptor {
  type: string;
  label?: string;
  description?: string;
  required?: boolean;
  defaultValue?: unknown;
  options?: CommandParamOption[] | CommandParamOptionSource;
  allowCustomValues?: boolean;
  templateType?: string;
  resourceType?: string;
  /** Workspace provider ids a `workspace` param may offer. */
  providers?: string[];
  accept?: string;
  multiple?: boolean;
  metadata?: Record<string, unknown>;
  resolvedFrom?: "resource";
}

export type CommandParamSchema = Record<string, CommandParamDescriptor>;

export interface Command {
  id: string;
  label: string;
  category?: string;
  description?: string;
  icon?: string;
  when?: string;
  params?: CommandParamSchema;
  resourceMutation?: import("@pstdio/sdk/extensions").CommandDefinition["resourceMutation"];
  copyResultToClipboard?: boolean;
}

export interface CommandHandler<TArgs = unknown, TResult = unknown> {
  prepareArgs?(
    args: TArgs,
    context?: WorkbenchCommandExecutionContext,
    onArgsChange?: (args: TArgs) => void,
  ): TArgs | Promise<TArgs>;
  execute(args: TArgs, context?: WorkbenchCommandExecutionContext): TResult | Promise<TResult>;
  isEnabled?(args: TArgs, context?: WorkbenchCommandExecutionContext): boolean;
  isVisible?(args: TArgs, context?: WorkbenchCommandExecutionContext): boolean;
  isToggled?(args: TArgs): boolean;
}

export interface RegisteredCommand extends RegisteredContributionMetadata {
  command: Command;
  handler: CommandHandler;
}

export interface CommandRegistryStoreState {
  commands: Record<string, RegisteredCommand>;
}

interface CommandRegistration {
  command: Command;
  handler: CommandHandler;
  metadata?: ContributionMetadata;
}

export interface CommandRegistry {
  registerCommands(entries: readonly CommandRegistration[]): Disposable;
  store: WorkbenchStore<CommandRegistryStoreState>;
  registerCommand<TArgs = unknown, TResult = unknown>(
    command: Command,
    handler: CommandHandler<TArgs, TResult>,
    metadata?: ContributionMetadata,
  ): Disposable;
  getCommand(id: string): RegisteredCommand | undefined;
  listCommands(): RegisteredCommand[];
  isCommandEnabled(id: string, args?: unknown, context?: WorkbenchCommandExecutionContext): boolean;
  isCommandVisible(id: string, args?: unknown, context?: WorkbenchCommandExecutionContext): boolean;
  isCommandToggled(id: string, args?: unknown): boolean;
  prepareCommandArgs(
    id: string,
    args: unknown,
    context?: WorkbenchCommandExecutionContext,
    onArgsChange?: (args: unknown) => void,
  ): Promise<unknown>;
  executeCommand(id: string, args?: unknown, context?: WorkbenchCommandExecutionContext): Promise<unknown>;
  onDidExecuteError(listener: WorkbenchCommandExecutionErrorListener): Disposable;
}

export interface CreateCommandRegistryInput {
  context?: ContextKeyService;
  getProjectId?(): string | undefined;
}

export const createCommandRegistry = (input: CreateCommandRegistryInput = {}): CommandRegistry => {
  const store = createWorkbenchStore<CommandRegistryStoreState>({
    name: "workbench.commands",
    initialState: { commands: {} },
  });

  const errorListeners = new Set<WorkbenchCommandExecutionErrorListener>();

  const requireCommand = (id: string) => {
    const record = store.getState().commands[canonicalRegistryId(store, id)];
    if (!record) throw new Error(`Command not registered: ${id}`);
    return record;
  };

  const emitError = (event: WorkbenchCommandExecutionError) => {
    for (const listener of errorListeners) listener(event);
  };

  // Validate a whole catalog against one draft. Subscribers only see the complete
  // set, and neither registration nor disposal copies the registry for each command.
  const registerCommands: CommandRegistry["registerCommands"] = (entries) => {
    if (!entries.length) return createDisposable(() => {});
    const commands = { ...store.getState().commands };
    const installed = entries.map(({ command, handler, metadata }) => {
      if (commands[command.id]) throw new Error(`Command already registered: ${command.id}`);
      const record = { ...normalizeContributionMetadata(metadata), command, handler };
      commands[command.id] = record;
      return record;
    });
    store.setState({ commands }, false, "registerCommand");
    return createDisposable(() => {
      const current = store.getState().commands;
      let next: typeof current | undefined;
      for (const record of installed) {
        const id = record.command.id;
        if (current[id] !== record) continue;
        next ??= { ...current };
        delete next[id];
      }
      if (next) store.setState({ commands: next }, false, "unregisterCommand");
    });
  };

  return {
    store,
    registerCommands,
    registerCommand(command, handler, metadata) {
      return registerCommands([{ command, handler: handler as CommandHandler, metadata }]);
    },

    getCommand(id) {
      return store.getState().commands[canonicalRegistryId(store, id)];
    },

    listCommands() {
      return Object.values(store.getState().commands).sort(byContributionPriority);
    },

    isCommandEnabled(id, args, context) {
      return requireCommand(id).handler.isEnabled?.(args, context) ?? true;
    },

    isCommandVisible(id, args, context) {
      const record = requireCommand(id);
      if (record.command.when) {
        const values = input.context?.store.getState().values ?? {};
        const scoped = context ? scopeWorkbenchResourceContextValues(values, context.resource) : values;
        if (!matchesContextExpression(scoped, record.command.when)) return false;
      }
      return record.handler.isVisible?.(args, context) ?? true;
    },

    isCommandToggled(id, args) {
      return requireCommand(id).handler.isToggled?.(args) ?? false;
    },

    async prepareCommandArgs(id, args, context, onArgsChange) {
      const prepare = requireCommand(id).handler.prepareArgs;
      return prepare ? prepare(args, context, onArgsChange) : args;
    },

    async executeCommand(id, args, context) {
      if (context?.projectId !== undefined && input.getProjectId && context.projectId !== input.getProjectId()) {
        throw new Error(`Command belongs to another project: ${id}`);
      }
      if (context?.isViewerCurrent?.() === false) throw new Error(`Command belongs to a closed viewer: ${id}`);
      const record = requireCommand(id);
      if (record.handler.isEnabled?.(args, context) === false) {
        const error = new Error(`Command is disabled: ${id}`);
        emitError({ commandId: id, args, error });
        throw error;
      }
      try {
        return await record.handler.execute(args, context);
      } catch (error) {
        emitError({ commandId: id, args, error });
        throw error;
      }
    },

    onDidExecuteError(listener) {
      errorListeners.add(listener);
      return createDisposable(() => {
        errorListeners.delete(listener);
      });
    },
  };
};
