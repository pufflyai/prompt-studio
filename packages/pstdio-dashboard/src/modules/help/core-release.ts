import signIn from "../../../../../documentation/images/prompt-studio-0-46-agents-light.svg?url";
import keyboard from "../../../../../documentation/images/prompt-studio-0-46-keyboard-light.gif?url";
import { curatedVersion } from "./core-version";

// Curated media travels with the dashboard so Home can upgrade independently.
export const coreRelease = {
  version: curatedVersion,
  features: [
    {
      title: "Navigate with the keyboard",
      description: "Press G to open the navigation menu. Use Ctrl + Tab to switch between open tabs.",
      image: keyboard,
    },
    {
      title: "Sign in from a session",
      description:
        "When an agent needs an account, sign in directly from the conversation and continue in the same session.",
      image: signIn,
    },
  ],
};
