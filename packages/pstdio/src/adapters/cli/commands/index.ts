import * as agentsCommand from "./agents";
import * as authCommand from "./auth";
import * as automationCommand from "./automation";
import * as closeCommand from "./close";
import cloudDeploymentCommand from "./cloud-deployment";
import * as connectionsCommand from "./connections";
import * as devicesCommand from "./devices";
import * as diagnosticsCommand from "./diagnostics";
import * as extensionsCommand from "./extensions";
import * as inboxCommand from "./inbox";
import * as loginCommand from "./login";
import * as logoutCommand from "./logout";
import * as logsCommand from "./logs";
import * as notificationsCommand from "./notifications";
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
  agentsCommand,
  authCommand,
  automationCommand,
  closeCommand,
  cloudDeploymentCommand,
  connectionsCommand,
  devicesCommand,
  diagnosticsCommand,
  extensionsCommand,
  inboxCommand,
  loginCommand,
  logoutCommand,
  logsCommand,
  notificationsCommand,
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
