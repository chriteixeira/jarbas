import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Text, render, useApp, useInput } from "ink";
import { RENDER_OPTIONS, enterRawMode, runTui } from "./run.js";
import type { TuiProps } from "./app.js";
import { GLOBAL_SCOPE, SAVED_SETUP } from "../../test/tui-fixtures.js";

/**
 * Pins what Ink 8 does with the kitty keyboard protocol under the options the real screen uses, so an
 * Ink upgrade that stops restoring the keyboard mode fails here: the native CLI must never inherit it.
 */

const QUERY = "\u001B[?u";
const PUSH = "\u001B[>1u";
const POP = "\u001B[<u";
const CHILD = "<<the native CLI runs here>>";
const RAW_ON = "<<raw mode on>>";
const RAW_OFF = "<<raw mode off>>";

// Ink loads restore-cursor, which at process exit writes "\u001B[?25h" to the real process.stderr, hard
// coded, once a TTY stream has hidden the cursor (the fake terminals below are TTYs). It cannot be given
// another stream, so that one sequence is dropped here and everything else passes through. The stub stays
// in place on purpose: the write happens after the tests, in the process exit hook.
const SHOW_CURSOR = "\u001B[?25h";
const writeToStderr = process.stderr.write.bind(process.stderr) as (...args: unknown[]) => boolean;
process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => (chunk === SHOW_CURSOR ? true : writeToStderr(chunk, ...rest))) as typeof process.stderr.write;

/** A terminal on both ends: Ink only asks for the protocol when stdin and stdout are TTYs. */
class TtyOut extends EventEmitter {
  isTTY = true;
  columns = 80;
  rows = 24;
  constructor(private readonly log: string[]) { super(); }
  write = (chunk: string, callback?: () => void): boolean => {
    if (chunk !== "") this.log.push(chunk);
    callback?.();
    return true;
  };
}

class TtyIn extends EventEmitter {
  isTTY = true;
  /** Whether the terminal is in raw mode now. */
  raw = false;
  private data: string | null = null;
  constructor(private readonly log: string[]) { super(); }
  write = (data: string): void => {
    this.data = data;
    this.emit("readable");
  };
  read = (): string | null => {
    const { data } = this;
    this.data = null;
    return data;
  };
  setEncoding(): void { /* the fake reads strings */ }
  setRawMode(mode: boolean): void {
    this.raw = mode;
    this.log.push(mode ? RAW_ON : RAW_OFF);
  }
  resume(): void { /* no terminal */ }
  pause(): void { /* no terminal */ }
  ref(): void { /* no event loop handle */ }
  unref(): void { /* no event loop handle */ }
}

/** Hands the terminal over on `s`, like the open in place does, and logs when the "child" runs. */
function Probe({ log }: { log: string[] }) {
  const { suspendTerminal } = useApp();
  useInput((input) => {
    if (input === "s") void suspendTerminal(async () => { log.push(CHILD); });
  });
  return <Text>probe</Text>;
}

const mounted: { unmount: () => void }[] = [];
afterEach(() => { for (const instance of mounted.splice(0)) instance.unmount(); });

function fakeStreams(log: string[]) {
  const stdin = new TtyIn(log);
  const io = {
    stdout: new TtyOut(log) as unknown as NodeJS.WriteStream,
    stderr: new TtyOut([]) as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    patchConsole: false,
  };
  return { stdin, io };
}

function start() {
  const log: string[] = [];
  const { stdin, io } = fakeStreams(log);
  const instance = render(<Probe log={log} />, { ...RENDER_OPTIONS, ...io });
  mounted.push(instance);
  return { log, stdin, instance };
}

const props: TuiProps = {
  ...SAVED_SETUP, entries: [], notices: [], reload: async () => ({ entries: [], notices: [] }), open: async () => "", prepare: async () => ({ refusal: "x" }),
  home: "/home/me", scope: GLOBAL_SCOPE, height: 24, width: 80, tmux: { available: false, reason: "not inside tmux" }, openTmux: async () => "",
  iterm: { available: false, reason: "not in iTerm2" }, openIterm: async () => "", versions: async () => undefined, mcp: async () => undefined, skills: async () => undefined,
};

const PROTOCOL = [QUERY, PUSH, POP, CHILD];

/** The protocol writes and the child marker in the order they happened, and with `tokens` also the raw mode switches. */
function events(log: string[], tokens: string[] = PROTOCOL): string[] {
  const found: string[] = [];
  for (const chunk of log) {
    let rest = chunk;
    for (;;) {
      const hits = tokens.map((token) => [token, rest.indexOf(token)] as const).filter(([, at]) => at >= 0);
      if (hits.length === 0) break;
      const [token, at] = hits.reduce((first, hit) => (hit[1] < first[1] ? hit : first));
      found.push(token);
      rest = rest.slice(at + token.length);
    }
  }
  return found;
}

async function until(check: () => void): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try { check(); return; } catch { await new Promise((resolve) => setTimeout(resolve, 5)); }
  }
  check();
}

describe("the kitty keyboard protocol on the real screen", () => {
  it("is asked for, turned on when the terminal answers, off around the handoff, back on after it, and off on exit", async () => {
    const { log, stdin, instance } = start();
    await until(() => { expect(events(log)).toEqual([QUERY]); });
    stdin.write("\u001B[?1u");
    await until(() => { expect(events(log)).toEqual([QUERY, PUSH]); });
    stdin.write("s");
    await until(() => { expect(events(log)).toEqual([QUERY, PUSH, POP, CHILD, PUSH]); });
    instance.unmount();
    await instance.waitUntilExit();
    expect(events(log)).toEqual([QUERY, PUSH, POP, CHILD, PUSH, POP]);
  });

  it("stays off for a terminal that does not answer: only the query is written, never a push or a pop", async () => {
    const { log, stdin, instance } = start();
    await until(() => { expect(events(log)).toEqual([QUERY]); });
    // Ink waits 200 ms for an answer.
    await new Promise((resolve) => setTimeout(resolve, 260));
    stdin.write("s");
    await until(() => { expect(events(log)).toEqual([QUERY, CHILD]); });
    instance.unmount();
    await instance.waitUntilExit();
    expect(events(log)).toEqual([QUERY, CHILD]);
  });

  it("turns it off before the app's exit settles, so a command started after quitting gets the plain keyboard", async () => {
    const { log, stdin, instance } = start();
    stdin.write("\u001B[?1u");
    await until(() => { expect(events(log)).toEqual([QUERY, PUSH]); });
    instance.unmount();
    await instance.waitUntilExit();
    expect(events(log).at(-1)).toBe(POP);
  });
});

describe("raw mode on the real screen", () => {
  const ALL = [...PROTOCOL, RAW_ON, RAW_OFF];

  it("is on before the keyboard query is written, so an answer that comes at once is not echoed, and off after the user quits", async () => {
    const log: string[] = [];
    const { stdin, io } = fakeStreams(log);
    const done = runTui(props, io);
    await vi.waitFor(() => { expect(events(log)).toEqual([QUERY]); expect(stdin.listenerCount("readable")).toBeGreaterThan(0); });
    const all = events(log, ALL);
    expect(all[0]).toBe(RAW_ON);
    expect(all.indexOf(RAW_ON)).toBeLessThan(all.indexOf(QUERY));
    expect(stdin.raw).toBe(true);
    stdin.write("\u0003");
    expect(await done).toBeUndefined();
    expect(stdin.raw).toBe(false);
    expect(events(log, ALL).at(-1)).toBe(RAW_OFF);
  });

  it("leaves the terminal cooked when Ink fails to start or its exit rejects", async () => {
    const log: string[] = [];
    const { stdin, io } = fakeStreams(log);
    const broken = { ...props, entries: null } as unknown as TuiProps;
    await expect(runTui(broken, io)).rejects.toThrow();
    expect(stdin.raw).toBe(false);
    expect(events(log, ALL)[0]).toBe(RAW_ON);
  });

  it("does nothing to a stdin that is not a terminal", () => {
    const log: string[] = [];
    const stdin = new TtyIn(log);
    stdin.isTTY = false;
    enterRawMode(stdin as unknown as NodeJS.ReadStream)();
    expect(log).toEqual([]);
  });

  it("stays balanced with Ink's own raw mode through the handoff: cooked while the child runs, raw again after, cooked at the end", async () => {
    const log: string[] = [];
    const { stdin, io } = fakeStreams(log);
    const restore = enterRawMode(io.stdin);
    const instance = render(<Probe log={log} />, { ...RENDER_OPTIONS, ...io });
    mounted.push(instance);
    await vi.waitFor(() => { expect(stdin.listenerCount("readable")).toBeGreaterThan(0); });
    stdin.write("s");
    await vi.waitFor(() => { expect(events(log)).toContain(CHILD); });
    const handoff = events(log, ALL);
    expect(handoff[handoff.indexOf(CHILD) - 1]).toBe(RAW_OFF);
    await vi.waitFor(() => { expect(stdin.raw).toBe(true); });
    instance.unmount();
    await instance.waitUntilExit();
    restore();
    expect(stdin.raw).toBe(false);
  });
});
