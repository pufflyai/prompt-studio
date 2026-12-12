import { defineCommandGroup } from "../../command-group";
import * as addCommand from "./add";
import * as automationsCommand from "./automations";
import * as checkCommand from "./check";
import * as devCommand from "./dev";
import * as exportCommand from "./export";
import * as installBrowserCommand from "./install-browser";
import * as packCommand from "./pack";
import * as permissionsCommand from "./permissions";
import * as preparePublicationCommand from "./prepare-publication";
import * as publicationCommand from "./publication";
import * as publishCommand from "./publish";
import * as publisherCommand from "./publisher";
import * as reviewCommand from "./review";
import * as testCommand from "./test";
import * as updateCommand from "./update";
import * as withdrawCommand from "./withdraw";

export const { command, describe, subcommands, builder, handler } = defineCommandGroup(
  { name: "extensions", describe: "Manage extension source installs" },
  addCommand,
  automationsCommand,
  checkCommand,
  devCommand,
  installBrowserCommand,
  updateCommand,
  reviewCommand,
  publicationCommand,
  testCommand,
  packCommand,
  exportCommand,
  withdrawCommand,
  publisherCommand,
  publishCommand,
  preparePublicationCommand,
  permissionsCommand,
);
