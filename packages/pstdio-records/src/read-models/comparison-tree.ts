import { randomUUID } from "node:crypto";
import { compareLocaleQueryText } from "pstdio-sync-contracts";
import { between } from "../core/positions";
import type { ComparisonState, DictionaryNode } from "./comparison-state";
import { DictionaryUnavailable } from "./comparison-state";
import type { ModelValueRef } from "./value-file-io";
import { ModelValueUnavailable } from "./value-file-io";

/** Persisted AVL equivalence classes. Rotations/transplants never rename a still-used slot/ref. */
export class ComparisonTree {
  constructor(readonly state: ComparisonState) {}

  private height(gen: string, id: number | null) {
    return this.state.node(gen, id)?.height ?? 0;
  }
  private update(gen: string, node: DictionaryNode) {
    node.height = 1 + Math.max(this.height(gen, node.l), this.height(gen, node.r));
    this.state.write(gen, node);
    return node;
  }
  private rotate(gen: string, node: DictionaryNode, left: boolean) {
    const child = this.state.node(gen, left ? node.r : node.l)!;
    if (left) {
      node.r = child.l;
      child.l = node.id;
    } else {
      node.l = child.r;
      child.r = node.id;
    }
    this.update(gen, node);
    return this.update(gen, child);
  }
  private balance(gen: string, node: DictionaryNode) {
    this.update(gen, node);
    const balance = this.height(gen, node.l) - this.height(gen, node.r);
    if (balance > 1) {
      const child = this.state.node(gen, node.l)!;
      if (this.height(gen, child.l) < this.height(gen, child.r)) node.l = this.rotate(gen, child, true).id;
      return this.rotate(gen, node, false);
    }
    if (balance < -1) {
      const child = this.state.node(gen, node.r)!;
      if (this.height(gen, child.r) < this.height(gen, child.l)) node.r = this.rotate(gen, child, false).id;
      return this.rotate(gen, node, true);
    }
    return node;
  }
  private insert(gen: string, root: number | null, node: DictionaryNode): number {
    if (root === null) return node.id;
    const parent = this.state.node(gen, root)!;
    if (node.slot < parent.slot) parent.l = this.insert(gen, parent.l, node);
    else parent.r = this.insert(gen, parent.r, node);
    return this.balance(gen, parent).id;
  }

  async reserve(
    key: string,
    gen: string,
    value: string,
    ref: ModelValueRef,
    locale: string,
    signal: AbortSignal,
    attempt: string,
  ) {
    for (;;) {
      signal.throwIfAborted();
      const observed = this.state.requireGeneration(key, gen);
      const start = this.state.generation(gen);
      let current = start.root;
      let equal: DictionaryNode | undefined;
      let lower: string | null = null,
        upper: string | null = null;
      while (current !== null) {
        signal.throwIfAborted();
        const node = this.state.node(gen, current)!;
        let lease: Awaited<ReturnType<typeof this.state.values.lease>> | undefined;
        try {
          lease = await this.state.values.lease({ sha256: node.sha256, byteLength: node.byte_length }, signal);
          if (typeof lease.value !== "string") throw new ModelValueUnavailable(new Error("Invalid class value"));
          const order = compareLocaleQueryText(value, lease.value, locale, true);
          if (!order) {
            equal = node;
            break;
          }
          if (order < 0) {
            upper = node.slot;
            current = node.l;
          } else {
            lower = node.slot;
            current = node.r;
          }
        } catch (error) {
          if (!(error instanceof ModelValueUnavailable)) throw error;
          const missing = { sha256: node.sha256, byteLength: node.byte_length };
          this.state.fault(key, gen, missing);
          throw new DictionaryUnavailable(key, gen, missing);
        } finally {
          lease?.close();
        }
      }
      const use = randomUUID();
      const result = this.state.store.readModelPlan(() => {
        signal.throwIfAborted();
        this.state.requireGeneration(key, gen, observed.health);
        const now = this.state.generation(gen);
        if (now.revision !== start.revision) return undefined;
        let node = equal && this.state.node(gen, equal.id);
        if (!node) {
          const id = now.counter + 1;
          if (!Number.isSafeInteger(id)) throw new Error("Comparison counter exhausted");
          const slot = between(lower, upper, key, id);
          this.state.statements.get("UPDATE rm_dictionary_generations SET counter=? WHERE gen=?").run(id, gen);
          this.state.statements
            .get("INSERT INTO rm_dictionary_nodes VALUES(?,?,?,?,?,NULL,NULL,1,0)")
            .run(gen, id, ref.sha256, ref.byteLength, slot);
          this.state.values.retainRef(`dictionary:${gen}:${id}`, ref);
          node = this.state.node(gen, id)!;
          this.state.root(gen, this.insert(gen, now.root, node));
        }
        node.uses++;
        this.state.write(gen, node);
        this.state.statements.get("INSERT INTO rm_dictionary_uses VALUES(?,?,?,?)").run(use, gen, node.id, attempt);
        return { use, slot: node.slot, gen };
      });
      if (result) return result;
    }
  }

  private takeMin(gen: string, root: number): { root: number | null; minimum: DictionaryNode } {
    const node = this.state.node(gen, root)!;
    if (node.l === null) return { root: node.r, minimum: node };
    const result = this.takeMin(gen, node.l);
    node.l = result.root;
    return { root: this.balance(gen, node).id, minimum: result.minimum };
  }
  private remove(gen: string, root: number | null, slot: string): number | null {
    if (root === null) throw new Error("Comparison class is absent");
    const node = this.state.node(gen, root)!;
    if (slot < node.slot) node.l = this.remove(gen, node.l, slot);
    else if (slot > node.slot) node.r = this.remove(gen, node.r, slot);
    else {
      if (node.l === null) return node.r;
      if (node.r === null) return node.l;
      const next = this.takeMin(gen, node.r);
      next.minimum.l = node.l;
      next.minimum.r = next.root;
      return this.balance(gen, next.minimum).id;
    }
    return this.balance(gen, node).id;
  }

  /** Caller owns a Store plan; deletion needs only indexed structure/slots, never a lost string. */
  release(use: string) {
    const held = this.state.statements.get("SELECT gen,node FROM rm_dictionary_uses WHERE use_id=?").get(use) as {
      gen: string;
      node: number;
    } | null;
    if (!held) return;
    const node = this.state.node(held.gen, held.node)!;
    this.state.statements.get("DELETE FROM rm_dictionary_uses WHERE use_id=?").run(use);
    node.uses--;
    if (node.uses) {
      this.state.write(held.gen, node);
      return;
    }
    this.state.root(held.gen, this.remove(held.gen, this.state.generation(held.gen).root, node.slot));
    this.state.statements.get("DELETE FROM rm_dictionary_nodes WHERE gen=? AND id=?").run(held.gen, node.id);
    this.state.values.unroot(`dictionary:${held.gen}:${node.id}`);
  }
}
