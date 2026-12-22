import { randomUUID } from "node:crypto";
import type { JsonObject } from "../core/types";
import type { Store } from "../store/store";
import type { ModelPreparationHooks } from "./file-builder";
import { MembershipState } from "./membership-state";
import { modelRowData, modelStringKey } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel } from "./types";
import { modelHash } from "./values";

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** One source row is indivisible; its posting writes and discarded attempts are bounded pages. */
export class ModelMembership {
  readonly state: MembershipState;
  private readonly active = new Set<string>();
  constructor(
    private readonly store: Store,
    statements: ModelStatements,
  ) {
    this.state = new MembershipState(store, statements);
  }

  drain(model: CompiledModel) {
    return !!model.members?.length && this.state.drain(model.id, this.active);
  }

  retire(model: string) {
    return this.state.drain(model, this.active);
  }

  hooks(previous?: ModelPreparationHooks): ModelPreparationHooks {
    return {
      drain: (model) => this.drain(model),
      remove: (model, item) => {
        previous?.remove(model, item);
        if (model.members?.length) this.state.remove(model.id, item);
      },
      prepare: async (model, item, fields, values, signal) => {
        const earlier = await previous?.prepare(model, item, fields, values, signal);
        let members: Awaited<ReturnType<ModelMembership["prepare"]>> | undefined;
        try {
          members = await this.prepare(model, item, fields, signal);
          return {
            publish() {
              earlier?.publish();
              members!.publish();
            },
            async close() {
              try {
                await members!.close();
              } finally {
                await earlier?.close();
              }
            },
          };
        } catch (error) {
          await earlier?.close();
          throw error;
        }
      },
    };
  }

  private async prepare(model: CompiledModel, item: string, fields: JsonObject, signal: AbortSignal) {
    if (!model.members?.length) return { publish() {}, close() {} };
    const hasMembers = model.members.some((field) => {
      const values = fields[field];
      return Array.isArray(values) && values.some((value) => typeof value === "string");
    });
    // With no new postings, only retire the old head in the checked row publication.
    if (!hasMembers) return { publish: () => this.state.remove(model.id, item), close() {} };
    const attempt = randomUUID();
    const data = modelRowData(model, fields);
    const tie = modelStringKey(item);
    this.active.add(attempt);
    const close = () => {
      this.active.delete(attempt);
      this.store.readModelPlan(() => this.state.abandon(model.id, attempt));
    };
    try {
      this.store.readModelPlan(() => this.state.begin(model.id, item, attempt));
      for (const field of model.members) {
        const values = fields[field];
        if (!Array.isArray(values)) continue;
        let page: string[] = [];
        const write = () => {
          signal.throwIfAborted();
          this.store.readModelPlan(() => this.state.write(model.id, item, attempt, field, page, tie, data));
          page = [];
        };
        for (const value of values) {
          if (typeof value !== "string") continue;
          page.push(modelHash(value));
          if (page.length === 500) {
            write();
            await turn();
          }
        }
        if (page.length) write();
      }
      return { publish: () => this.state.publish(model.id, item, attempt), close };
    } catch (error) {
      close();
      throw error;
    }
  }
}
