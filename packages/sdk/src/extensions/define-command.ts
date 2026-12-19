import type {
  CommandDefinition,
  CommandStreamDeclaration,
  ContributionDefinition,
  HookDefinition,
  ImplementedContract,
  JsonValue,
  MiddlewareDefinition,
  ParamObjectSchema,
  ParamsOf,
  Struct,
} from "pstdio-api-contracts/extension-kernel";

type CommandContribution<
  TSchema extends ParamObjectSchema | undefined,
  TResult,
  TChunk extends JsonValue,
> = CommandDefinition<TSchema, TResult, Record<string, unknown>, TChunk> & ContributionDefinition<"command">;
type CommandInput<TSchema extends ParamObjectSchema | undefined, TResult, TChunk extends JsonValue> = Omit<
  CommandDefinition<TSchema, TResult, Record<string, unknown>, TChunk>,
  "ref" | "implements"
> & {
  /** Contracts this command fulfils. Each contract's params must be valid here, and the result must fit the contract. */
  implements?: readonly ImplementedContract<
    TSchema extends ParamObjectSchema ? ParamsOf<TSchema> : Record<string, never>,
    TResult
  >[];
} & (TSchema extends ParamObjectSchema ? { params: TSchema } | { implements?: never } : unknown);

/**
 * Define a single command outside an extension's object literal. Use this when commands
 * grow large enough to split into separate files, or when you need to share a command
 * shape across extensions. The `params` schema drives the inferred shape of the
 * handler's second argument.
 *
 * @example
 *   export const sayHello = defineCommand({
 *     title: "Say hello",
 *     params: { name: params.text({ required: true }) },
 *     async run(ctx, commandParams) {
 *       commandParams.name; // string
 *     },
 *   });
 */
export function defineCommand<
  const TSchema extends ParamObjectSchema | undefined = undefined,
  TResult = unknown,
  TChunk extends JsonValue = never,
>(definition: CommandInput<TSchema, TResult, TChunk>): CommandContribution<TSchema, TResult, TChunk>;
export function defineCommand<
  const TSchema extends ParamObjectSchema | undefined = undefined,
  TResult = unknown,
  TChunk extends JsonValue = never,
>(definition: CommandInput<TSchema, TResult, TChunk>) {
  return { ...definition, ref: { kind: "command" as const, id: definition.id } };
}

/**
 * Define middleware for a command.
 */
export const defineMiddleware = <TParams extends Struct = Struct, TResult = unknown>(
  definition: Omit<MiddlewareDefinition<TParams, TResult>, "ref">,
): MiddlewareDefinition<TParams, TResult> => ({
  ...definition,
  ref: { kind: "middleware", id: definition.id },
});

/**
 * Define a hook for an event.
 */
export const defineHook = <TPayload extends Struct = Struct>(
  definition: Omit<HookDefinition<TPayload>, "ref">,
): HookDefinition<TPayload> => ({
  ...definition,
  ref: { kind: "hook", id: definition.id },
});

export const streamOf = <TChunk extends JsonValue>(): CommandStreamDeclaration<TChunk> => ({ kind: "stream" });
