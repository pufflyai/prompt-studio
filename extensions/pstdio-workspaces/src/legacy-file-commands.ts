import { type CommandContext, commandRef, defineCommand, params } from "@pstdio/sdk/extensions";

// Keep existing CLI calls and saved command references usable after installing Files.
const forward = (id: string) => async (ctx: CommandContext, args: Record<string, string | boolean | undefined>) => {
  const values = Object.fromEntries(
    Object.entries(args).filter((entry): entry is [string, string | boolean] => entry[1] !== undefined),
  );
  const result = await ctx.commands.execute(commandRef({ extensionId: "pstdio.files", id }), {
    params: values,
    resource: ctx.resource,
  });
  if (!result.ok) throw new Error(result.reason);
  for (const target of result.navigationRequests ?? []) ctx.navigation.open(target);
  return result.value;
};

const createParams = { parent: params.text(), name: params.text({ required: true }) };
const path = params.text({ required: true });
export const legacyFileCommands = [
  defineCommand({ id: "open-files", title: "Open project files", cli: true, params: {}, run: forward("open-files") }),
  ...(["create-file", "create-directory"] as const).map((id) =>
    defineCommand({
      id,
      title: id === "create-file" ? "New file" : "New folder",
      cli: true,
      mutating: true,
      params: createParams,
      run: forward(id),
    }),
  ),
  defineCommand({
    id: "rename-entry",
    title: "Rename entry",
    cli: true,
    mutating: true,
    params: { path, name: createParams.name },
    run: forward("rename-entry"),
  }),
  defineCommand({
    id: "show-delete-entry",
    title: "Delete entry",
    cli: true,
    mutating: true,
    confirmation: { kind: "delete", subjectParam: "path", confirmedParam: "confirmed" },
    params: { path: params.text({ required: true, resolvedFrom: "resource" }), confirmed: params.boolean() },
    run: forward("show-delete-entry"),
  }),
  defineCommand({
    id: "delete-entry",
    title: "Delete entry",
    cli: true,
    mutating: true,
    params: {
      workspaceId: params.text({ required: true }),
      path,
      confirmed: params.boolean({ required: true }),
      selected: params.text(),
    },
    run: forward("delete-entry"),
  }),
];
