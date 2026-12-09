import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { readCatalog } from "./catalog";
import { addShader, deleteConfig, duplicateConfig, listShaders, readConfig, updateConfig } from "./configs";
import { shadersChanged } from "./events";

const findShader = async (ctx: CommandContext, id: string) => {
  const shader = (await readCatalog(projectFiles(ctx))).find((item) => item.id === id);
  if (!shader) throw new Error(`Unknown shader "${id}"`);
  return shader;
};

const projectFiles = (ctx: Pick<CommandContext, "projectFiles">) => {
  if (!ctx.projectFiles) throw new Error("Shader studies need a local project folder");
  return ctx.projectFiles;
};
const version = { shader: params.text({ required: true }), version: params.text({ required: true }) };

const list = defineCommand({
  id: "shaders.list",
  cli: true,
  title: l10n("shaders.list", "List shaders and their versions"),
  params: {},
  async run(ctx) {
    return (await listShaders(projectFiles(ctx))).map((shader) => ({
      ...shader,
      versions: shader.versions.map(({ id, name }) => ({ id, name })),
    }));
  },
});

const add = defineCommand({
  id: "shaders.add",
  cli: true,
  mutating: true,
  title: l10n("shaders.add", "Add a shader study"),
  params: {
    shader: params.text({ required: true }),
  },
  async run(ctx, input) {
    const config = await addShader(projectFiles(ctx), await findShader(ctx, input.shader));
    await ctx.events.emit(shadersChanged, {});
    return config;
  },
});

const read = defineCommand({
  id: "version.read",
  cli: true,
  title: l10n("version.read", "Read a shader version"),
  params: version,
  async run(ctx, input) {
    return readConfig(projectFiles(ctx), await findShader(ctx, input.shader), input.version);
  },
});

const update = defineCommand({
  id: "version.update",
  cli: true,
  mutating: true,
  title: l10n("version.update", "Update a shader version"),
  params: { ...version, values: params.json<Record<string, number>, { required: true }>({ required: true }) },
  async run(ctx, input) {
    const config = await updateConfig(projectFiles(ctx), await findShader(ctx, input.shader), input.version, {
      values: input.values,
    });
    await ctx.events.emit(shadersChanged, {});
    return config;
  },
});

const rename = defineCommand({
  id: "version.rename",
  cli: true,
  mutating: true,
  title: l10n("version.rename", "Rename a shader version"),
  params: { ...version, name: params.text({ required: true }) },
  async run(ctx, input) {
    const config = await updateConfig(projectFiles(ctx), await findShader(ctx, input.shader), input.version, {
      name: input.name,
    });
    await ctx.events.emit(shadersChanged, {});
    return config;
  },
});

const duplicate = defineCommand({
  id: "version.duplicate",
  cli: true,
  mutating: true,
  title: l10n("version.duplicate", "Duplicate a shader version"),
  params: { ...version, name: params.text({ required: true }) },
  async run(ctx, input) {
    const config = await duplicateConfig(
      projectFiles(ctx),
      await findShader(ctx, input.shader),
      input.version,
      input.name,
    );
    await ctx.events.emit(shadersChanged, {});
    return config;
  },
});

const remove = defineCommand({
  id: "version.delete",
  cli: true,
  mutating: true,
  title: l10n("version.delete", "Delete a shader version"),
  params: version,
  async run(ctx, input) {
    await deleteConfig(projectFiles(ctx), await findShader(ctx, input.shader), input.version);
    await ctx.events.emit(shadersChanged, {});
    return { deleted: input.version };
  },
});

export const shaderCommands = {
  "shaders.list": list,
  "shaders.add": add,
  "version.read": read,
  "version.update": update,
  "version.rename": rename,
  "version.duplicate": duplicate,
  "version.delete": remove,
};
