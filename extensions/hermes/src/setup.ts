import { defineCommand, definePage, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { configuredGatewayModels } from "./gateway";
import { findHermes, installHermes, readModel, setupMessage, supportsLocalSessions } from "./local-install";

const modelSetupView = defineView({
  id: "model-setup",
  title: l10n("hermes.model.configure", "Configure Hermes model"),
  body: {
    kind: "terminal",
    async session(ctx) {
      const hermes = await findHermes(ctx.process);
      if (!hermes) throw new Error(setupMessage);
      return { command: [hermes.executable, "setup", "model"] };
    },
  },
});

const modelSetupPage = definePage({
  id: "model-setup",
  path: "model-setup",
  title: l10n("hermes.model.configure", "Configure Hermes model"),
  mode: workbenchModes.project,
  main: { kind: "view", view: modelSetupView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const configure = defineCommand({
  id: "configure-model",
  title: l10n("hermes.model.configure", "Configure Hermes model"),
  cli: true,
  palette: [{ group: "Hermes" }],
  async run(ctx) {
    const hermes = await findHermes(ctx.process);
    if (!hermes) throw new Error(setupMessage);
    ctx.navigation.open({ kind: "page", page: modelSetupPage.ref });
    return { command: [hermes.executable, "setup", "model"] };
  },
});

const setup = defineCommand({
  id: "setup",
  title: l10n("hermes.setup", "Set up Hermes"),
  cli: true,
  mutating: true,
  palette: [{ group: "Hermes" }],
  async run(ctx) {
    const gateway = await configuredGatewayModels(ctx.connections);
    if (gateway !== undefined) {
      if (!gateway.length) throw new Error("The configured Hermes gateway did not provide a model.");
      return { status: "ready", transport: "gateway", model: gateway[0]?.id };
    }
    const hermes = await installHermes(ctx.process, ctx.signal);
    if (!(await supportsLocalSessions(ctx.process, hermes.executable)))
      throw new Error(
        "Update your existing Hermes Agent installation with hermes update, then run Set up Hermes again.",
      );
    const model = await readModel(ctx.process, hermes.executable);
    if (model) return { status: "ready", transport: "local", model, version: hermes.version };
    ctx.navigation.open({ kind: "page", page: modelSetupPage.ref });
    return { status: "configure-model", command: [hermes.executable, "setup", "model"], version: hermes.version };
  },
});

export const setupContributions = {
  commands: [setup, configure],
  views: [modelSetupView],
  pages: [modelSetupPage],
};
