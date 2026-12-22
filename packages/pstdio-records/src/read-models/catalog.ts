import { ReadModelError } from "./errors";
import type { ModelBundle } from "./types";

/** Owned copies of the actual runtime catalog; absence is never interpreted as an admitted empty set. */
export class ModelCatalog {
  private definitions = new Map<string, ModelBundle>();
  private known = false;
  private generation = 0;
  constructor(bundles?: readonly ModelBundle[]) {
    if (bundles) this.prepare(bundles).publish();
  }

  get(id: string) {
    return this.definitions.get(id);
  }

  ids() {
    return new Set(this.definitions.keys());
  }

  declared() {
    return this.known ? this.ids() : undefined;
  }

  guard() {
    const generation = this.generation;
    return () => {
      if (this.generation !== generation) throw new ReadModelError("model_source_changed");
    };
  }

  /** Allocate/validate before installation; publication and rollback perform plain owned-state assignments. */
  prepare(bundles: readonly ModelBundle[]) {
    const next = new Map(bundles.map((bundle) => [bundle.id, structuredClone(bundle)]));
    if (next.size !== bundles.length) throw new ReadModelError("model_input_invalid", "Duplicate model bundle");
    const previous = this.definitions;
    const known = this.known;
    let published = false;
    return {
      publish: () => {
        this.definitions = next;
        this.known = true;
        this.generation++;
        published = true;
      },
      restore: () => {
        if (!published) return;
        this.definitions = previous;
        this.known = known;
        this.generation++;
        published = false;
      },
    };
  }
}
