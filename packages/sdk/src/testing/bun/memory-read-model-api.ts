import type { RecordReadModels } from "pstdio-api-contracts/extension-kernel";

/** Preserve the caller's exact request before the fixture's first asynchronous admission. */
export const ownMemoryReadModelApi = (target: RecordReadModels): RecordReadModels => ({
  prepare: (input, options) => target.prepare(structuredClone(input), options),
  select: (input, options) => target.select(structuredClone(input), options),
  project: (input, options) => target.project(structuredClone(input), options),
  summarize: (input, options) => target.summarize(structuredClone(input), options),
  validate: (input, options) => target.validate(structuredClone(input), options),
  watch: (input, observer, options) => target.watch(structuredClone(input), observer, options),
});
