import type { McpRow, McpRowType } from "../../../../inventory/mcp/mcp-view.js";
import type { ItemTexts } from "../../../components/description.js";
import { agentLabel } from "../../../lib/row.js";

/**
 * What each type means, as data next to the type: the description bar's line and the popup's paragraph. They say what the type is and nothing
 * about the server itself, because nothing but the name, the type, and the Codex switch is read. The key is exhaustive, so a new type fails to
 * compile until it has a text.
 */
export const TYPE_TEXTS: Record<McpRowType, ItemTexts> = {
  stdio: {
    short: "A local program the CLI starts (stdio).",
    details: [
      "A local program. The CLI starts it on your computer and talks to it through",
      "its standard input and output. This is the stdio type.",
    ],
  },
  http: {
    short: "A remote server reached over the network (http).",
    details: [
      "A remote server. The CLI reaches it at a web address, over the network.",
      "This is the http type.",
    ],
  },
  sse: {
    short: "A remote server reached over the network (sse).",
    details: [
      "A remote server. The CLI reaches it at a web address, over the network, and",
      "the server sends its answers as a stream (server-sent events). This is the",
      "sse type.",
    ],
  },
  ws: {
    short: "A server reached over a WebSocket connection (ws).",
    details: [
      "A server that the CLI reaches over a WebSocket connection. This is the ws",
      "type.",
    ],
  },
  sdk: {
    short: "A server of the sdk type. Nothing more is read.",
    details: [
      "A server of the sdk type. Jarbas reads only the type, so it can say no",
      "more about what this server is.",
    ],
  },
  unknown: {
    short: "Jarbas could not tell the type (unknown).",
    details: [
      "Jarbas could not tell the type. Either the entry names a type that Jarbas",
      "does not know, or it names none and has neither a command key nor a url",
      "key.",
    ],
  },
  mixed: {
    short: "The CLIs give this server different types (mixed).",
    details: [
      "The CLIs list this server under the same name, but with different types,",
      "such as stdio in one and http in the other.",
    ],
  },
};

/** The paragraph of a row that a CLI has switched off. Only a Codex entry can say so, with `enabled = false`. */
const DISABLED_DETAILS: readonly string[] = [
  "Codex has this server switched off: its config file has `enabled = false`",
  "for it. The list marks that with (disabled), and only for Codex.",
];

/** The closing paragraph of every popup: what Jarbas reads to show the list, what it never reads, and that it changes nothing. */
const CLOSING: readonly string[] = [
  "Jarbas reads only the server name, its type, and whether Codex has it",
  "switched off, in ~/.claude.json and ~/.codex/config.toml. CLAUDE_CONFIG_DIR",
  "and CODEX_HOME can move those files. It never reads the value of a command,",
  "an argument, a URL, an environment variable, a header, or a secret, and it",
  "never changes a file.",
];

/** The names of the CLIs that have the server switched off, as `Codex` or `Claude and Codex`. */
function switchedOff(row: McpRow): string {
  return row.agents.filter((agent) => agent.disabled).map((agent) => agentLabel(agent.provider)).join(" and ");
}

/**
 * The texts of a row. The bar's line is the type's own line, followed by `Switched off in Codex.` when a CLI has the server switched off. The
 * popup has the type's paragraph, the paragraph about the switch for a row that has one, and the closing paragraph, a blank line between them.
 */
export function mcpTexts(row: McpRow): ItemTexts {
  const off = switchedOff(row);
  const texts = TYPE_TEXTS[row.type];
  return {
    short: off === "" ? texts.short : `${texts.short} Switched off in ${off}.`,
    details: [...texts.details, "", ...(off === "" ? [] : [...DISABLED_DETAILS, ""]), ...CLOSING],
  };
}
