import type { CommandContext } from "@pstdio/sdk/extensions";

// The fixture supplies GitHub's public command boundary; packaged coverage installs the real owner.
export const withGithubProvider = (ctx: CommandContext) => {
  const execute = ctx.commands.execute;
  ctx.commands.execute = (async (ref, input) => {
    if (ref.extensionId !== "pstdio.github") return execute(ref, input);
    const params = input?.params as { url?: string };
    if (ref.id === "pull-requests.import") {
      const url = new URL(params.url!);
      const id = `https://${url.hostname}${url.pathname.replace(/(\/pull\/\d+).*/, "$1")}`.toLowerCase();
      return { ok: true, value: { type: "pull-request", id, extensionId: "pstdio.github", projectId: ctx.projectId } };
    }
    return execute(ref, input);
  }) as typeof execute;
  return ctx;
};
