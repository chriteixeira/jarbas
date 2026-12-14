import type { SetupOption } from "../../config/setup.js";

/** The name of every option of the Setup screen, as its Options panel lists it. Home names new options with the same words. */
export const OPTION_LABELS: Record<SetupOption, string> = {
  sync: "Read sessions",
  mcp: "Read MCP servers",
  skills: "Read skills",
  running: "Show running sessions",
  limits: "Show usage limits",
  syncOnStart: "Sync on start",
  checkUpdates: "Check for updates",
};
