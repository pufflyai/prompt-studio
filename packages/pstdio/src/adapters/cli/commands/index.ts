import { accountCommand } from "./account";
import * as agentsCommand from "./agents";
import * as closeCommand from "./close";
import cloudDeploymentCommand from "./cloud-deployment";
import * as connectionsCommand from "./connections";
import * as devicesCommand from "./devices";
import { diagnosticsCommand } from "./diagnostics";
import * as extensionsCommand from "./extensions";
import * as loginCommand from "./login";
import * as logoutCommand from "./logout";
import * as logsCommand from "./logs";
import * as performanceCommand from "./performance";
import { performanceObserverCommand } from "./performance-observer";
import * as projectsCommand from "./projects";
import * as resourcesCommand from "./resources";
import * as serveCommand from "./serve";
import * as sessionsCommand from "./sessions";
import { teamsCommand } from "./teams";
import * as updateChannelCommand from "./update-channel";
import * as viewsCommand from "./views";
import * as workbenchCommand from "./workbench";
import * as workspaceCommand from "./workspace";

export const topLevelCommandModules = [
  accountCommand,
  agentsCommand,
  closeCommand,
  cloudDeploymentCommand,
  connectionsCommand,
  devicesCommand,
  diagnosticsCommand,
  extensionsCommand,
  loginCommand,
  logoutCommand,
  logsCommand,
  performanceCommand,
  performanceObserverCommand,
  viewsCommand,
  projectsCommand,
  resourcesCommand,
  serveCommand,
  sessionsCommand,
  teamsCommand,
  updateChannelCommand,
  workbenchCommand,
  workspaceCommand,
];

export const topLevelCommandNames = topLevelCommandModules.map(({ command }) => command.split(" ")[0]);
