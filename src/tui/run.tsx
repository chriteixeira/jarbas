import { render } from "ink";
import type { RenderOptions } from "ink";
import { App } from "./app.js";
import type { TuiProps } from "./app.js";
import { isTuiResult } from "./screens/sessions/result.js";
import type { TuiResult } from "./screens/sessions/result.js";

/**
 * How the real screen is rendered. `kittyKeyboard` in `auto` mode asks the terminal whether it speaks
 * the kitty keyboard protocol (`CSI ? u`) and turns it on (`CSI > 1 u`, "disambiguate escape codes")
 * only when it answers within 200 ms, so Ctrl+Enter and Shift+Enter can be told from Enter; a terminal
 * that does not answer keeps its usual keys. Ink turns the protocol off again (`CSI < u`) before it
 * hands the terminal to a native CLI (`suspendTerminal`) and on unmount, and back on after a handoff.
 */
export const RENDER_OPTIONS = {
  interactive: true, alternateScreen: true, exitOnCtrlC: false, kittyKeyboard: { mode: "auto" },
} as const satisfies RenderOptions;

/** The streams the screen is drawn on and read from. The real terminal when none are given; tests pass fakes. */
interface RenderIo {
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  stderr?: NodeJS.WriteStream;
  patchConsole?: boolean;
}

/**
 * Switches stdin to raw mode and returns the function that switches it off again. Ink writes the
 * keyboard query (`CSI ? u`) in its constructor, before its own raw mode is on, so a terminal that
 * answers at once would have the answer echoed onto the screen (`^[[?1u` before the first frame).
 * Raw mode is a flag on the terminal, not a count, so Ink's own `setRawMode(true)` and `(false)` on
 * top of this one stay balanced: it turns the flag off when the screen unmounts and around the handoff
 * to a native CLI, and `runTui` turns it off at the very end on every path (Ink does not when it
 * fails before any input hook ran). Does nothing when stdin is not a terminal that has raw mode.
 */
export function enterRawMode(stdin: NodeJS.ReadStream): () => void {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") return () => undefined;
  stdin.setRawMode(true);
  return () => {
    try { stdin.setRawMode(false); } catch { /* the stream is already gone: nothing left to restore */ }
  };
}

/**
 * Draws the screen on the real terminal, full height on the alternate screen, and resolves when the
 * user quits. Ctrl+C is handled by the app itself (`exitOnCtrlC: false`), the same path tests use.
 * `interactive: true` because the `tui` command has already checked that stdin and stdout are
 * terminals, and Ink would otherwise treat a set `CI` variable as a non-interactive run: a blank
 * screen and no terminal handoff for the native CLI.
 *
 * It resolves with what the app exited with, or nothing. Ink resolves only after the app has
 * unmounted, left the alternate screen, and given the terminal back (raw mode off, cursor shown),
 * so a command in the result can be started right away. Raw mode is switched on before Ink starts (see
 * `enterRawMode`) and off again when this returns or throws.
 */
export async function runTui(props: TuiProps, io: RenderIo = {}): Promise<TuiResult | undefined> {
  const restoreRawMode = enterRawMode(io.stdin ?? process.stdin);
  try {
    const result: unknown = await render(<App {...props} />, { ...RENDER_OPTIONS, ...io }).waitUntilExit();
    return isTuiResult(result) ? result : undefined;
  } finally {
    restoreRawMode();
  }
}
