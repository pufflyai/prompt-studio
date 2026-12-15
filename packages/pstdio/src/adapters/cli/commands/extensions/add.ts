import { PstdioApiError } from "@pstdio/sdk/client";
import type { Arguments, Argv } from "yargs";
import { apiClient } from "@/features/api-client";
import { findProjectRoot, readConfig } from "@/features/config/config";
import { ensureApi } from "@/features/ensure-api";
import { localExtensionSourceRequest } from "@/features/extensions/local-source-request";
import { isLocalExtensionSource } from "@/features/extensions/upload-source";
import { type AddReview, folderRequest, githubRequest, parseSource, showTargetConflict } from "./add-review";
import { type ExtensionsAddArgs, formatInstallOutput, linkedProjectRequired } from "./shared";

export const command = "add <source>";
export const describe = "Install an extension from PSX, GitHub, a package or a folder";

export const builder = (yargs: Argv) =>
  yargs
    .positional("source", {
      type: "string",
      demandOption: true,
      describe: "PSX publisher.name, HTTPS GitHub repository URL, .tgz package or local folder",
    })
    .option("name", {
      type: "string",
      describe: "Install folder name",
    })
    .option("force", {
      type: "boolean",
      default: false,
      describe: "Replace an existing install or switch the active copy",
    })
    .option("skip-install", {
      type: "boolean",
      default: false,
      describe: "Skip dependency installation",
    })
    .option("branch", {
      type: "string",
      describe: "GitHub branch to inspect (defaults to the repository HEAD)",
    })
    .option("tag", { type: "string", describe: "GitHub tag to inspect" })
    .option("commit", { type: "string", describe: "Full 40-character GitHub commit SHA" })
    .option("path", { type: "string", describe: "Extension folder within the GitHub repository (. for root)" })
    .option("trust-source", { type: "boolean", describe: "Approve running code at the specified --commit" })
    .option("expected-target", { type: "string", describe: "Reviewed destination token for --force" })
    .option("link", {
      type: "boolean",
      default: false,
      describe: "Keep following the folder, for example one synced by OneDrive, and offer its changes as updates",
    });

type Deps = AddReview & {
  ensureApi: typeof ensureApi;
  findProjectRoot: typeof findProjectRoot;
  readConfig: typeof readConfig;
  install: ReturnType<typeof apiClient>["extensions"]["install"];
};
const defaultDeps: Deps = {
  cwd: () => process.cwd(),
  ensureApi,
  findProjectRoot,
  readConfig,
  install: (...args) => apiClient().extensions.install(...args),
  upload: (source, options, projectId) => localExtensionSourceRequest(projectId, source, options),
  inspectGitHub: (...args) => apiClient().extensions.inspectGitHub(...args),
  inspectInstallTarget: (...args) => apiClient().extensions.inspectInstallTarget(...args),
  ask: process.stdin.isTTY && process.stdout.isTTY ? async (question) => prompt(question) : undefined,
  log: console.log,
};

const resolveLinkedProject = (deps: Pick<Deps, "cwd" | "findProjectRoot" | "readConfig">) => {
  const root = deps.findProjectRoot(deps.cwd());
  if (!root) return null;
  const projectId = deps.readConfig(root)?.project_id;
  return projectId ? { projectId, root } : null;
};

export const createHandler =
  (deps: Deps = defaultDeps) =>
  async (argv: Arguments<ExtensionsAddArgs>) => {
    const project = resolveLinkedProject(deps);
    if (!project) {
      const source = isLocalExtensionSource(argv.source) ? argv.source : undefined;
      throw linkedProjectRequired({ command: "add", cwd: deps.cwd(), source });
    }
    const choice = parseSource(argv);
    const { projectId } = project;
    await deps.ensureApi(process.env.PSTDIO_API_URL);
    try {
      const prepare = async () => {
        if (choice.kind === "github") return githubRequest(projectId, argv, choice.input, deps);
        if (choice.kind === "local") return folderRequest(projectId, argv, deps);
        return {
          source: { kind: "catalog", name: argv.source },
          installName: argv.name,
          expectedId: argv.source,
          expectedTarget: argv["expected-target"],
          force: Boolean(argv["expected-target"]),
          skipInstall: argv["skip-install"],
        } as const;
      };
      const result = await deps.install(projectId, await prepare());
      deps.log(formatInstallOutput(result.source, projectId));
      const git = result.extension.gitSource;
      if (git) deps.log(`Pinned source: ${git.url}@${git.commit}#${git.path}`);
    } catch (error) {
      if (error instanceof PstdioApiError && error.status === 409) {
        deps.log(error.message);
        if (error.code === "extension_target_changed") showTargetConflict(error.details, deps);
        process.exitCode = 1;
        return;
      }
      throw error;
    }
  };
export const handler = createHandler();
