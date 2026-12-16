/** What a password prompt got: the typed text, a cancel (Ctrl+C, or Ctrl+D on an empty line), or no terminal to ask on. */
export type PasswordAnswer = { kind: "entered"; value: string } | { kind: "cancelled" } | { kind: "no-terminal" };

/** Asks for a password without echo. Injected, so tests never touch a terminal. */
export type AskPassword = (prompt: string) => Promise<PasswordAnswer>;

/** The part of `process.stdin` the prompt uses. */
interface PromptInput {
  isTTY?: boolean;
  isRaw?: boolean;
  setRawMode(mode: boolean): unknown;
  on(event: "data", listener: (chunk: Buffer | string) => void): unknown;
  off(event: "data", listener: (chunk: Buffer | string) => void): unknown;
  resume(): unknown;
  pause(): unknown;
}

const ENTER = new Set(["\r", "\n"]);
const ERASE = new Set(["\u007f", "\b"]);
const CONTROL = /\p{Cc}/u;

/**
 * A prompt on a terminal in raw mode: nothing typed is echoed, Backspace erases, Enter ends, Ctrl+C cancels. Escape sequences
 * (arrow keys) are dropped. The prompt goes to `output` (stderr), never stdout.
 */
export function terminalPassword(input: PromptInput, output: { write(text: string): unknown }): AskPassword {
  return (prompt) => new Promise((resolve) => {
    if (!input.isTTY) {
      resolve({ kind: "no-terminal" });
      return;
    }
    const wasRaw = input.isRaw === true;
    const typed: string[] = [];
    const finish = (answer: PasswordAnswer): void => {
      input.off("data", onData);
      input.setRawMode(wasRaw);
      input.pause();
      output.write("\n");
      resolve(answer);
    };
    const onData = (chunk: Buffer | string): void => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (text.startsWith("\u001b")) return;
      for (const character of text) {
        if (ENTER.has(character)) return finish({ kind: "entered", value: typed.join("") });
        if (character === "\u0003" || (character === "\u0004" && typed.length === 0)) return finish({ kind: "cancelled" });
        if (ERASE.has(character)) typed.pop();
        else if (!CONTROL.test(character)) typed.push(character);
      }
    };
    output.write(prompt);
    input.setRawMode(true);
    input.on("data", onData);
    input.resume();
  });
}
