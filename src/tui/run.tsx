import { render } from "ink";
import { App } from "./app.js";
import type { TuiProps } from "./app.js";

/**
 * Draws the screen on the real terminal, full height on the alternate screen, and resolves when the
 * user quits. Ctrl+C is handled by the app itself (`exitOnCtrlC: false`), the same path tests use.
 * `interactive: true` because the `tui` command has already checked that stdin and stdout are
 * terminals, and Ink would otherwise treat a set `CI` variable as a non-interactive run: a blank
 * screen and no terminal handoff for the native CLI.
 */
export async function runTui(props: TuiProps): Promise<void> {
  await render(<App {...props} />, { interactive: true, alternateScreen: true, exitOnCtrlC: false }).waitUntilExit();
}
