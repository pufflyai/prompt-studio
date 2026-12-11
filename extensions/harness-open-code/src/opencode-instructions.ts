import { type ParseError, parse } from "jsonc-parser";

// OpenCode natively discovers every configured instructions path in addition to global and
// project AGENTS.md. Keep this override in the owned child; never edit native configuration.
export const opencodeInstructionEnvironment = (environment: NodeJS.ProcessEnv, instructionsPath?: string) => {
  if (!instructionsPath) return environment;
  const errors: ParseError[] = [];
  const config = parse(environment.OPENCODE_CONFIG_CONTENT || "{}", errors, { allowTrailingComma: true });
  if (errors.length || !config || typeof config !== "object" || Array.isArray(config))
    throw new Error("OpenCode native inline config is invalid; cannot add the session instruction file.");
  if (
    config.instructions !== undefined &&
    (!Array.isArray(config.instructions) || config.instructions.some((value: unknown) => typeof value !== "string"))
  )
    throw new Error("OpenCode native inline config instructions must be a list of paths.");
  return {
    ...environment,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...config,
      instructions: [...new Set([...(config.instructions ?? []), instructionsPath])],
    }),
  };
};
