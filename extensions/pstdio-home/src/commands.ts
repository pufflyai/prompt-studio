import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { buildHome } from "./build-home";
import { readHome } from "./data";

export const commands = {
  "build-home": buildHome,
  read: defineCommand({
    id: "read",
    title: l10n("commands.read", "Read project home"),
    cli: true,
    run: readHome,
  }),
};
