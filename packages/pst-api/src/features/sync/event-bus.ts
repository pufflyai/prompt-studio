import { createHmac } from "node:crypto";
import { desktopProofInput, desktopSignalSchema, desktopSignalTable } from "pst-api-contracts";
export interface SyncEvent {
  table: string;
  op: "set" | "delete";
  data: unknown;
  seq: number;
}

// Delivery context stays inside the host. Replay and wire consumers receive the original sync event.
type EventOrigin = "resource_anchor_refresh";
type Subscriber = (event: SyncEvent, origin?: EventOrigin) => void;

const DEFAULT_BUFFER_SIZE = 1000;

export class EventBus {
  // A sequence is only meaningful within the lifetime of this replay buffer.
  readonly streamId = crypto.randomUUID();
  private _seq = 0;
  private buffer: SyncEvent[] = [];
  private bufferSize: number;
  private subscribers = new Set<Subscriber>();

  readonly #desktopKey?: string;
  constructor(options?: { bufferSize?: number; desktopKey?: string }) {
    this.#desktopKey = options?.desktopKey;
    this.bufferSize = options?.bufferSize ?? DEFAULT_BUFFER_SIZE;
  }

  get seq() {
    return this._seq;
  }

  emit(table: string, op: "set" | "delete", data: unknown, origin?: EventOrigin) {
    if (table === desktopSignalTable && this.#desktopKey) {
      const parsed = desktopSignalSchema.safeParse(data);
      if (!parsed.success) return;
      const issuedAt = Date.now();
      const mac = createHmac("sha256", this.#desktopKey).update(desktopProofInput(parsed.data, issuedAt)).digest("hex");
      data = { ...parsed.data, proof: { issuedAt, mac } };
    }
    this._seq++;
    const event: SyncEvent = { table, op, data, seq: this._seq };

    // Desktop signals only reach live subscribers. Never retain their payload for replay.
    if (table !== desktopSignalTable) this.buffer.push(event);
    if (this.buffer.length > this.bufferSize) {
      this.buffer.shift();
    }

    for (const cb of this.subscribers) {
      if (origin) cb(event, origin);
      else cb(event);
    }
  }

  subscribe(cb: Subscriber) {
    this.subscribers.add(cb);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  getSince(seq: number) {
    return this.buffer.filter((e) => e.seq > seq);
  }

  minSeq() {
    return this.buffer.length > 0 ? this.buffer[0].seq : null;
  }
}
