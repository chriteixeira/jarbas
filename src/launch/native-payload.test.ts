import { describe, expect, it, vi } from "vitest";
import { PATH_ENV_MAX_CHARS, PAYLOAD_MAX_HEX, checkRequest, decodePayload, encodePayload } from "./native-payload.js";
import type { NativeRequest } from "./native-payload.js";

const CLAUDE: NativeRequest = { cwd: "/work/my app", provider: "claude-code", id: "0f6c1d3e-0000-4000-8000-00000000a1fa", cliPath: "/opt/jarbas-test/bin/claude" };
const CODEX: NativeRequest = { cwd: "/work/shop", provider: "codex", id: "019a1b2c-3d4e-7f00-8a00-0123456789ab", cliPath: "/opt/jarbas-test/bin/codex" };

const OPENCODE: NativeRequest = { cwd: "/work/shop", provider: "opencode", id: "ses_de637c6f4ffehpeMi4sI54ZC4O", cliPath: "/opt/jarbas-test/bin/opencode" };

const hexOf = (value: unknown): string => Buffer.from(JSON.stringify(value), "utf8").toString("hex");

describe("encodePayload and decodePayload", () => {
  it.each([CLAUDE, CODEX, OPENCODE])("round-trips a request as lowercase hex", (request) => {
    const hex = encodePayload(request);
    expect(hex).toMatch(/^[0-9a-f]+$/);
    expect(decodePayload(hex ?? "")).toEqual(request);
  });

  it("round-trips the PATH when the request has one, and writes no pathEnv when it has none", () => {
    const withPath = { ...CODEX, pathEnv: "/home/me/.nvm/versions/node/v24.1.0/bin:/usr/local/bin:/usr/bin:/bin" };
    expect(decodePayload(encodePayload(withPath) ?? "")).toEqual(withPath);
    const without = decodePayload(encodePayload(CODEX) ?? "");
    expect(without).toEqual(CODEX);
    expect(without).not.toHaveProperty("pathEnv");
    expect(Buffer.from(encodePayload(CODEX) ?? "", "hex").toString("utf8")).not.toContain("pathEnv");
  });

  it("accepts a PATH of exactly the longest length, with the rest of a long request still under the cap", () => {
    const request = { ...CLAUDE, pathEnv: "/".padEnd(PATH_ENV_MAX_CHARS, "a") };
    expect(request.pathEnv).toHaveLength(PATH_ENV_MAX_CHARS);
    expect(decodePayload(encodePayload({ ...request, cwd: `/${"d".repeat(1000)}` }) ?? "")).toEqual({ ...request, cwd: `/${"d".repeat(1000)}` });
  });

  it.each<[string, string]>([
    ["over the longest length", `/${"a".repeat(PATH_ENV_MAX_CHARS)}`],
    ["empty", ""],
    ["with a newline", "/usr/bin\n/evil"],
    ["with an escape character", "/usr/bin:\u001b[2J"],
    ["with a NUL", "/usr/bin\u0000/bin"],
    ["with a DEL", "/usr/bin\u007f"],
  ])("does not encode a PATH %s", (_name, pathEnv) => {
    expect(encodePayload({ ...CLAUDE, pathEnv })).toBeUndefined();
  });

  it("carries awkward folder names intact, since only hex reaches the command text", () => {
    const request = { ...CLAUDE, cwd: "/work/my \"app\" $HOME `x` ; café 日本 \\ #{host}" };
    expect(decodePayload(encodePayload(request) ?? "")).toEqual(request);
  });

  it("writes only the known fields, whatever else the object holds", () => {
    const hex = encodePayload({ ...CLAUDE, extra: "x" } as NativeRequest);
    expect(Object.keys(JSON.parse(Buffer.from(hex ?? "", "hex").toString("utf8")))).toEqual(["cwd", "provider", "id", "cliPath"]);
    const withPath = encodePayload({ ...CLAUDE, pathEnv: "/usr/bin", extra: "x" } as NativeRequest);
    expect(Object.keys(JSON.parse(Buffer.from(withPath ?? "", "hex").toString("utf8")))).toEqual(["cwd", "provider", "id", "cliPath", "pathEnv"]);
  });

  it("refuses to encode a request longer than the cap", () => {
    expect(encodePayload({ ...CLAUDE, cwd: `/${"a".repeat(PAYLOAD_MAX_HEX)}` })).toBeUndefined();
  });

  it("decodes a payload exactly at the cap and refuses one character more", () => {
    const base = hexOf({ ...CLAUDE, cwd: "/" });
    const padding = (PAYLOAD_MAX_HEX - base.length) / 2;
    const atCap = hexOf({ ...CLAUDE, cwd: `/${"a".repeat(padding)}` });
    expect(atCap).toHaveLength(PAYLOAD_MAX_HEX);
    expect(decodePayload(atCap)).toBeDefined();
    expect(decodePayload(`${atCap}00`)).toBeUndefined();
  });

  const good = hexOf(CLAUDE);
  it.each<[string, string]>([
    ["an empty payload", ""],
    ["uppercase hex", good.toUpperCase()],
    ["an odd length", good.slice(0, -1)],
    ["a non-hex character", `${good.slice(0, -2)}zz`],
    ["a space", `${good} `],
    ["an option-like value", "-x"],
    ["a payload over the cap", "7b".repeat(PAYLOAD_MAX_HEX)],
    ["a PATH that is not a string", hexOf({ ...CLAUDE, pathEnv: ["/usr/bin"] })],
    ["an empty PATH", hexOf({ ...CLAUDE, pathEnv: "" })],
    ["a PATH over the longest length", hexOf({ ...CLAUDE, pathEnv: `/${"a".repeat(PATH_ENV_MAX_CHARS)}` })],
    ["a PATH with a newline", hexOf({ ...CLAUDE, pathEnv: "/usr/bin\n/evil" })],
    ["a PATH with an escape character", hexOf({ ...CLAUDE, pathEnv: "/usr/bin:\u001b]0;x\u0007" })],
    ["another environment variable", hexOf({ ...CLAUDE, env: { LD_PRELOAD: "/x" } })],
    ["a null PATH", hexOf({ ...CLAUDE, pathEnv: null })],
    ["text that is not JSON", Buffer.from("not json").toString("hex")],
    ["invalid UTF-8", `${good.slice(0, -2)}ff`],
    ["a JSON string", hexOf("x")],
    ["a JSON array", hexOf([CLAUDE])],
    ["null", hexOf(null)],
    ["an extra field", hexOf({ ...CLAUDE, shell: true })],
    ["a missing field", hexOf({ cwd: CLAUDE.cwd, provider: CLAUDE.provider, id: CLAUDE.id })],
    ["an unknown provider", hexOf({ ...CLAUDE, provider: "gemini" })],
    ["a session ID with a leading dash", hexOf({ ...CLAUDE, id: "--dangerously-skip-permissions" })],
    ["an empty session ID", hexOf({ ...CLAUDE, id: "" })],
    ["a session ID with surrounding spaces", hexOf({ ...CLAUDE, id: " abc " })],
    ["a session ID with a control character", hexOf({ ...CLAUDE, id: "abc\u001b[2J" })],
    ["a number as session ID", hexOf({ ...CLAUDE, id: 12 })],
    ["a session ID with shell characters that the catalog would keep", hexOf({ ...CLAUDE, id: "a b;$(x)" })],
    ["an OpenCode ID for a Claude Code request", hexOf({ ...CLAUDE, id: OPENCODE.id })],
    ["a Claude Code ID for an OpenCode request", hexOf({ ...OPENCODE, id: CLAUDE.id })],
    ["a relative folder", hexOf({ ...CLAUDE, cwd: "work/app" })],
    ["an empty folder", hexOf({ ...CLAUDE, cwd: "" })],
    ["a relative CLI path", hexOf({ ...CLAUDE, cliPath: "bin/claude" })],
    ["a bare CLI name", hexOf({ ...CLAUDE, cliPath: "claude" })],
    ["a CLI named after the other provider", hexOf({ ...CLAUDE, cliPath: "/opt/jarbas-test/bin/codex" })],
    ["a CLI with another name", hexOf({ ...CLAUDE, cliPath: "/bin/sh" })],
    ["an opencode request with the program opencode2", hexOf({ ...OPENCODE, cliPath: "/opt/jarbas-test/bin/opencode2" })],
    ["an opencode request with the program claude", hexOf({ ...OPENCODE, cliPath: "/opt/jarbas-test/bin/claude" })],
    ["a claude request with the program opencode", hexOf({ ...CLAUDE, cliPath: "/opt/jarbas-test/bin/opencode" })],
    ["a CLI whose name only starts with the program", hexOf({ ...CODEX, cliPath: "/opt/jarbas-test/bin/codex-evil" })],
    ["a __proto__ field", Buffer.from(`{"cwd":"/w","provider":"codex","id":"a","cliPath":"/b/codex","__proto__":{"x":1}}`).toString("hex")],
  ])("refuses %s", (_name, hex) => {
    expect(decodePayload(hex)).toBeUndefined();
  });
});

describe("checkRequest", () => {
  it("passes only when the folder is a directory and the CLI an executable file", async () => {
    const isDirectory = vi.fn(async () => true);
    const isExecutableFile = vi.fn(async () => true);
    expect(await checkRequest(CLAUDE, { isDirectory, isExecutableFile })).toBe(true);
    expect(isDirectory).toHaveBeenCalledWith(CLAUDE.cwd);
    expect(isExecutableFile).toHaveBeenCalledWith(CLAUDE.cliPath);
    expect(await checkRequest(CLAUDE, { isDirectory: async () => false, isExecutableFile })).toBe(false);
    expect(await checkRequest(CLAUDE, { isDirectory, isExecutableFile: async () => false })).toBe(false);
    expect(await checkRequest(CLAUDE, { isDirectory: async () => { throw new Error("EACCES"); }, isExecutableFile })).toBe(false);
  });
});
