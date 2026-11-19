import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

/** Asks one question. Resolves to an empty answer when the input ends first, so it never hangs. */
export function askLine(question: string, input: Readable, output: Writable): Promise<string> {
  const lines = createInterface({ input, output, terminal: false });
  return new Promise<string>((resolve) => {
    lines.once("close", () => resolve(""));
    output.write(question);
    lines.once("line", (line) => { resolve(line); lines.close(); });
  });
}
