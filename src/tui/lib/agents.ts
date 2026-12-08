import { providerSchema } from "../../catalog/catalog.js";
import type { Provider } from "../../catalog/catalog.js";
import type { DetailsItem, ItemTexts } from "../components/description.js";
import { cliName } from "./row.js";

/** The agents Home lists, in the fixed provider order: each row of the Agents panel is selectable, and Enter opens that agent's overview. */
export const AGENTS: readonly Provider[] = providerSchema.options;

/** What the overview of each agent shows besides the install and the sessions: Claude Code and Codex also have MCP servers and skills that Jarbas can read. */
const READS_MORE: Record<Provider, boolean> = { "claude-code": true, codex: true, opencode: false };

/** The opening lines of an agent row's details: what its overview shows. */
function shows(provider: Provider): string[] {
  const name = cliName(provider);
  return READS_MORE[provider]
    ? [`The overview of ${name}: how it is installed, its version, its sessions`, "in your catalog, and how many MCP servers and skills it has."]
    : [`The overview of ${name}: how it is installed, its version, and its`, "sessions in your catalog."];
}

/** How Jarbas knows it: the same for every agent, with the reads only for one that has them. */
function knows(provider: Provider): string[] {
  return [
    "Jarbas finds the program on your PATH and follows its links to tell how it",
    "was installed. It starts nothing for that and keeps no path. The version is",
    ...(READS_MORE[provider]
      ? ["the one in this table. MCP servers and skills are read only when the", "overview opens, and only when Settings allows it."]
      : ["the one in this table."]),
  ];
}

/** The description bar line and the details of an agent row on Home. Each short line is at most 78 characters, each details line at most 76 (`status-texts.test.ts`). */
export function agentTexts(provider: Provider): ItemTexts {
  return {
    short: `See how ${cliName(provider)} is installed and what Jarbas knows about it.`,
    details: [...shows(provider), "", ...knows(provider), "", "Enter opens the overview. Escape goes back to Home."],
  };
}

/** An agent row as the details need it: the full name (the popup's title) and its texts. */
export function agentItem(provider: Provider): DetailsItem {
  return { label: cliName(provider), texts: agentTexts(provider) };
}
