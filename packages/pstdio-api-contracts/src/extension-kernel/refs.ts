import type { CommandRef, ContractRef } from "./types/commands";
import type { EventRef } from "./types/events";
import type { Struct } from "./types/json";
import type { ParamDescriptor, ParamObjectSchema, ParamValue } from "./types/params";

interface ExternalRefInput {
  extensionId: string;
  id: string;
}

interface ExtensionOwner {
  publisher: string;
  name: string;
}

interface CommandRefFactory {
  <TParams extends Struct = Struct, TResult = unknown>(input: ExternalRefInput): CommandRef<TParams, TResult>;
  forExtension(
    owner: ExtensionOwner,
  ): <TParams extends Struct = Struct, TResult = unknown>(id: string) => CommandRef<TParams, TResult>;
}

const createCommandRef = <TParams extends Struct = Struct, TResult = unknown>(
  input: ExternalRefInput,
): CommandRef<TParams, TResult> => ({ ...input, kind: "command" });

/** Build a typed cross-extension command reference. */
export const commandRef: CommandRefFactory = Object.assign(createCommandRef, {
  forExtension:
    (owner: ExtensionOwner) =>
    <TParams extends Struct = Struct, TResult = unknown>(id: string): CommandRef<TParams, TResult> =>
      createCommandRef({ extensionId: `${owner.publisher}.${owner.name}`, id }),
});

/** Build a typed event reference from separate ownership and local identity. */
export const eventRef = <TPayload extends Struct = Struct>(input: ExternalRefInput): EventRef<TPayload> => ({
  ...input,
  kind: "event",
});

type DescriptorFor<Value, D extends ParamDescriptor = ParamDescriptor<Value>> = D extends ParamDescriptor
  ? ParamValue<D> extends Value
    ? D
    : never
  : never;
type ContractSchema<P extends Struct> = keyof P extends never
  ? ParamObjectSchema
  : {
      [K in keyof P]-?: DescriptorFor<Exclude<P[K], undefined>> &
        (undefined extends P[K] ? { required?: false } : { required: true });
    };

interface ContractRefFactory {
  forExtension(
    owner: ExtensionOwner,
  ): <TParams extends Struct = Struct, TResult = unknown>(
    id: string,
    options?: { schema?: ContractSchema<TParams> },
  ) => ContractRef<TParams, TResult>;
}

/** Build a typed contract that commands from any extension can implement. */
export const contractRef: ContractRefFactory = {
  forExtension: (owner) => (id, options) => ({
    extensionId: `${owner.publisher}.${owner.name}`,
    kind: "contract",
    id,
    ...(options?.schema ? { schema: options.schema } : {}),
  }),
};

/** The runtime id of a contract, used to match implementers and to scope webview grants. */
export const contractRefId = (contract: Pick<ContractRef, "extensionId" | "id">) =>
  `${contract.extensionId}.contract.${contract.id}`;
