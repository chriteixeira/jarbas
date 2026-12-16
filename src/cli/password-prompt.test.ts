import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { terminalPassword } from "./password-prompt.js";

/** A stand-in for `process.stdin` on a terminal: records raw mode and lets a test type. */
class FakeInput extends EventEmitter {
  isRaw = false;
  rawModes: boolean[] = [];
  paused = true;

  constructor(readonly isTTY: boolean) {
    super();
  }

  setRawMode(mode: boolean): this {
    this.isRaw = mode;
    this.rawModes.push(mode);
    return this;
  }

  resume(): this {
    this.paused = false;
    return this;
  }

  pause(): this {
    this.paused = true;
    return this;
  }

  type(text: string): void {
    this.emit("data", Buffer.from(text, "utf8"));
  }
}

function setup(isTTY = true): { input: FakeInput; written: string[]; ask: ReturnType<typeof terminalPassword> } {
  const input = new FakeInput(isTTY);
  const written: string[] = [];
  return { input, written, ask: terminalPassword(input, { write: (text) => { written.push(text); } }) };
}

describe("terminalPassword", () => {
  it("reads in raw mode without echo, erases with Backspace, drops escape sequences, and restores the terminal", async () => {
    const { input, written, ask } = setup();
    const answer = ask("Password: ");
    input.type("pass");
    input.type("\u001b[A");
    input.type("x\u007fwörd");
    input.type("\r");
    expect(await answer).toEqual({ kind: "entered", value: "passwörd" });
    expect(written).toEqual(["Password: ", "\n"]);
    expect(input.rawModes).toEqual([true, false]);
    expect(input.paused).toBe(true);
    expect(input.listenerCount("data")).toBe(0);
  });

  it("cancels on Ctrl+C, and on Ctrl+D on an empty line", async () => {
    const first = setup();
    const cancelled = first.ask("Password: ");
    first.input.type("abc\u0003");
    expect(await cancelled).toEqual({ kind: "cancelled" });
    const second = setup();
    const ended = second.ask("Password: ");
    second.input.type("\u0004");
    expect(await ended).toEqual({ kind: "cancelled" });
  });

  it("asks nothing when stdin is not a terminal", async () => {
    const { input, written, ask } = setup(false);
    expect(await ask("Password: ")).toEqual({ kind: "no-terminal" });
    expect(written).toEqual([]);
    expect(input.rawModes).toEqual([]);
  });
});
