import { describe, expect, it } from "vitest";
import { codexServers } from "./mcp-codex.js";

const MARKER = "MARKER-CODEX-SECRET";

describe("codexServers", () => {
  it("takes only the mcp_servers table: projects, plugins, marketplaces, and every other table give nothing", () => {
    const toml = `
model = "${MARKER}"
[projects."/work/${MARKER}"]
trust_level = "trusted"
[plugins."${MARKER}@market"]
enabled = true
[marketplaces.m]
source = "${MARKER}"
[mcp_servers.files]
command = "${MARKER}"
args = ["${MARKER}"]
env = { TOKEN = "${MARKER}" }
[mcp_servers.docs]
url = "https://example.test/?key=${MARKER}"
http_headers = { Authorization = "${MARKER}" }
[mcp_servers.docs.oauth]
client_secret = "${MARKER}"
[mcp_servers.off]
command = "c"
enabled = false
[mcp_servers.streamable]
type = "sse"
url = "u"
`;
    const servers = codexServers(toml);
    expect(servers).toEqual([
      { provider: "codex", name: "docs", type: "http", disabled: false },
      { provider: "codex", name: "files", type: "stdio", disabled: false },
      { provider: "codex", name: "off", type: "stdio", disabled: true },
      { provider: "codex", name: "streamable", type: "sse", disabled: false },
    ]);
    expect(JSON.stringify(servers)).not.toContain(MARKER);
  });

  it("reads a quoted table name, and a name that looks like a prototype key", () => {
    expect(codexServers('[mcp_servers."my server"]\ncommand = "c"\n[mcp_servers.__proto__]\nurl = "u"\n')?.map((server) => server.name)).toEqual(["__proto__", "my server"]);
  });

  it.each([["no mcp_servers table", 'model = "x"\n'], ["mcp_servers that is text", 'mcp_servers = "x"\n'], ["an empty file", ""]])("is readable and empty for %s", (_name, toml) => {
    expect(codexServers(toml)).toEqual([]);
  });

  it("is undefined (unreadable) for invalid TOML, with nothing of the text kept", () => {
    expect(codexServers(`[mcp_servers.a\ncommand = ${MARKER}`)).toBeUndefined();
  });
});
