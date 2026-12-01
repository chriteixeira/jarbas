import { describe, expect, it } from "vitest";
import { MCP_NAME_MAX, serversOf } from "./mcp-entries.js";
import type { McpType } from "./mcp-entries.js";
import { cellWidth } from "../tui/text.js";

const typeOf = (entry: unknown): McpType | undefined => serversOf("claude-code", { x: entry }, false)[0]?.type;

describe("serversOf: the type", () => {
  it.each(["stdio", "http", "sse", "ws", "sdk"])("takes the entry's own `%s`", (type) => {
    // `command` and `url` are both there to show that the named type wins over both.
    expect(typeOf({ type, command: "c", url: "u" })).toBe(type);
  });

  it.each([
    ["a command key", { command: "c" }, "stdio"],
    ["a url key", { url: "u" }, "http"],
    ["both a command and a url key: stdio first", { command: "c", url: "u" }, "stdio"],
    ["neither", { args: ["a"] }, "unknown"],
    ["an unlisted type, which is not guessed from a url key", { type: "grpc", url: "u" }, "unknown"],
    ["a type that is not a string, which is not guessed from a command key", { type: 7, command: "c" }, "unknown"],
    ["a null type, which still counts as a type key", { type: null, url: "u" }, "unknown"],
    ["an empty command value, which still counts as present", { command: "" }, "stdio"],
    ["a null url value, which still counts as present", { url: null }, "http"],
  ] as const)("is derived from %s", (_name, entry, expected) => {
    expect(typeOf(entry)).toBe(expected);
  });
});

describe("serversOf: what an entry gives", () => {
  it("is the name, the type, the provider, and the disabled flag, built from scratch: no marker of any other field comes out", () => {
    const MARKER = "MARKER-SECRET-VALUE";
    const entry = {
      command: MARKER, args: [MARKER], url: `https://example.test/?token=${MARKER}`, env: { KEY: MARKER }, headers: { Authorization: MARKER },
      http_headers: { A: MARKER }, headersHelper: MARKER, oauth: { client_secret: MARKER }, cwd: MARKER, bearer_token_env_var: MARKER, timeout: 5, extra: { nested: MARKER },
    };
    const servers = serversOf("codex", { docs: entry }, true);
    expect(servers).toEqual([{ provider: "codex", name: "docs", type: "stdio", disabled: false }]);
    expect(JSON.stringify(servers)).not.toContain(MARKER);
  });

  it("never echoes the text of `type` or `enabled`, which can be anything", () => {
    const servers = serversOf("codex", { a: { type: "MARKER-TYPE", enabled: "MARKER-ENABLED" } }, true);
    expect(servers).toEqual([{ provider: "codex", name: "a", type: "unknown", disabled: false }]);
  });

  it("skips an entry that is not a plain object", () => {
    const map = { text: "MARKER", number: 3, list: ["MARKER"], nothing: null, yes: true, real: { command: "c" } };
    expect(serversOf("claude-code", map, false).map((server) => server.name)).toEqual(["real"]);
  });

  it.each([["a list", ["MARKER"]], ["text", "MARKER"], ["null", null], ["a number", 3], ["nothing", undefined]])("gives nothing for a map that is %s", (_name, map) => {
    expect(serversOf("claude-code", map, false)).toEqual([]);
  });

  it("marks a server disabled only for a literal `false` of `enabled`, and only when asked to honour it", () => {
    const map = { off: { enabled: false }, on: { enabled: true }, text: { enabled: "false" }, zero: { enabled: 0 }, unset: {} };
    const disabled = (honour: boolean): string[] => serversOf("codex", map, honour).filter((server) => server.disabled).map((server) => server.name);
    expect(disabled(true)).toEqual(["off"]);
    expect(disabled(false)).toEqual([]);
  });

  it("sorts by name", () => {
    expect(serversOf("codex", { b: {}, a: {}, c: {}, B: {} }, true).map((server) => server.name)).toEqual(["B", "a", "b", "c"]);
  });
});

describe("serversOf: the name", () => {
  it("is made printable, so a terminal control in a key cannot reach the screen", () => {
    const [server] = serversOf("claude-code", { "evil\u001B[31m": {} }, false);
    expect(server?.name).toBe("evil�[31m");
  });

  it("is cut to the maximum in cells, ending in an ellipsis; one at the maximum is kept whole", () => {
    const exact = "e".repeat(MCP_NAME_MAX);
    const [kept, cut] = serversOf("claude-code", { [exact]: {}, [`${exact}x`]: {} }, false);
    expect(kept?.name).toBe(exact);
    expect(cut?.name).toBe(`${"e".repeat(MCP_NAME_MAX - 1)}…`);
    expect(cellWidth(serversOf("claude-code", { [`日`.repeat(60)]: {} }, false)[0]?.name ?? "")).toBeLessThanOrEqual(MCP_NAME_MAX);
  });
});
