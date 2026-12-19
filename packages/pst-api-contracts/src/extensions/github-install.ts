import { z } from "zod";

const url = z
  .string()
  .max(260)
  .regex(
    /^https:\/\/github\.com\/[a-z0-9][a-z0-9-]*\/(?!\.{1,2}(?:\.git)?\/?$)(?!\.git\/?$)[a-z0-9_.-]+\/?$/i,
    "Use an HTTPS GitHub repository URL without credentials or a branch.",
  )
  .transform((value) =>
    value
      .replace(/^https:\/\/github\.com\//i, "https://github.com/")
      .replace(/\/$/, "")
      .replace(/\.git$/i, ""),
  );
const commit = z
  .string()
  .regex(/^[0-9a-f]{40}$/i)
  .toLowerCase();
const path = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) =>
      value === "." ||
      value
        .split("/")
        .every(
          (part) =>
            part &&
            !/[\\:#*?<>|"~]/.test(part) &&
            !/[. ]$/.test(part) &&
            !/^\.git$/i.test(part) &&
            Array.from(part).every((c) => c.charCodeAt(0) >= 32),
        ),
    "Use a relative folder inside the repository.",
  );
const refValue = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (value) =>
      !value.startsWith("-") &&
      !value.includes("..") &&
      !value.includes("@{") &&
      !/[~^:?*\\[\s]/.test(value) &&
      value
        .split("/")
        .every((part) => part && !part.startsWith(".") && !part.endsWith(".lock") && !part.endsWith(".")) &&
      Array.from(value).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127),
    "Choose a branch, tag or full commit.",
  );
const ref = z
  .object({ kind: z.enum(["auto", "branch", "tag", "commit"]), value: refValue })
  .strict()
  .refine((v) => v.kind !== "commit" || commit.safeParse(v.value).success, "Provide a full commit SHA.");
export const inspectGitHubSchema = z.object({ url, path: path.optional(), ref: ref.optional() }).strict();
export const gitSourceSchema = z.object({ url, path, commit }).strict();
export const githubInstallSchema = gitSourceSchema
  .extend({
    kind: z.literal("github"),
    expectedId: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/),
    trustSource: z.literal(true),
  })
  .strict();
const scope = z.enum(["user", "repo"]);
const candidate = z.object({
  path,
  id: z.string(),
  displayName: z.string(),
  version: z.string(),
  scope,
  enginesPstdio: z.string(),
  extensionPack: z.array(z.string()).optional(),
  incompatibleReason: z.string().optional(),
});
export const githubInspectionSchema = z.object({ url, commit, candidates: z.array(candidate) });
export const inspectInstallTargetSchema = z.union([
  z.object({ hostFolder: z.string().min(1), installName: z.string().optional() }).strict(),
  z
    .object({
      id: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/),
      scope,
      installName: z
        .string()
        .min(1)
        .refine((name) => !/[\\/:]/.test(name) && name !== "." && name !== ".." && name.trim() === name),
      github: gitSourceSchema.optional(),
    })
    .strict(),
]);
export const installTargetSchema = z.object({
  id: z.string(),
  version: z.string().optional(),
  displayName: z.string().optional(),
  extensionPack: z.array(z.string()).optional(),
  expectedSource: z.string().optional(),
  host: z.string(),
  project: z.string(),
  scope,
  installName: z.string(),
  existing: z
    .object({
      id: z.string(),
      version: z.string().nullable(),
      source: z.string(),
      switchOnly: z.boolean().optional(),
      activeSource: z.string().optional(),
      affectedProjects: z.array(z.string()),
      otherAffectedProjectCount: z.number(),
      localEdits: z.enum(["present", "none", "unknown"]),
      expectedTarget: z.string(),
    })
    .optional(),
});
export type InspectGitHub = z.infer<typeof inspectGitHubSchema>;
export type GitHubInspection = z.infer<typeof githubInspectionSchema>;
export type GithubInstall = z.infer<typeof githubInstallSchema>;
export type InspectInstallTarget = z.infer<typeof inspectInstallTargetSchema>;
export type InstallTarget = z.infer<typeof installTargetSchema>;
