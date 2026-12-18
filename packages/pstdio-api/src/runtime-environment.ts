import { applyRuntimeEnvironment } from "pst-paths";

// Direct API launches do not pass through the CLI or desktop bootstraps.
applyRuntimeEnvironment(process.env);
