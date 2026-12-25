import type { NativeTextTarget, TextEditingConnectionInput } from "pst-api-contracts";
import type { TextEditingEvent, TextEditingOpened, TextWireSnapshot } from "pst-api-contracts/extension-kernel";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import type { createNativeDocumentService } from "../native-documents/documents";
export interface TextEditingDeps {
  documents: ReturnType<typeof createNativeDocumentService> & { recordFields?: true };
  access: (
    input: Parameters<typeof import("../native-documents/source-access").resolveNativeTextAccess>[1],
  ) => ReturnType<typeof import("../native-documents/source-access").resolveNativeTextAccess>;
  catalog: ExtensionsRouteDeps["extensionRuntimeCatalog"];
}
export interface TextGrant {
  token: string;
  target: NativeTextTarget;
  documentKey: string;
  generation?: string;
  ownerId: string;
  editable: boolean;
}
export interface TextMember {
  id: string;
  handle: string;
  grant?: TextGrant;
  room?: Awaited<ReturnType<TextEditingDeps["documents"]["open"]>>;
  queue: Promise<unknown>;
  sequence: number;
  lastFrame?: string;
  lastAck?: TextWireSnapshot;
  version: number;
  ready?: string;
  replay?: { identity: string; result: TextEditingOpened };
  stop?: () => void;
  refresh?: () => void;
  updatePresence?: () => Promise<void>;
  selection: { anchor: string; head: string } | null;
}
export interface TextConnection {
  projectId: string;
  token: string;
  input: TextEditingConnectionInput;
  extensionId?: string;
  grants: Map<string, TextGrant>;
  selected?: string;
  members: Map<string, TextMember>;
  releasing: Map<TextMember, Promise<void> | undefined>;
  pending: Set<Promise<unknown>>;
  active: boolean;
  disposed: boolean;
  listeners: Set<(event: TextEditingEvent) => void>;
  buffered: Map<string | symbol, TextEditingEvent>;
  barrier?: {
    id: string;
    waiting: Set<TextMember>;
    work: Promise<void>;
    resolve: () => void;
    reject: (error: unknown) => void;
  };
}
export interface TextConnectionAddress {
  projectId: string;
  token: string;
}
