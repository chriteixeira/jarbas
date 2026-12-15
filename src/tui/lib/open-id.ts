import type { TerminalActionId } from "../../launch/terminal.js";

/** Where a session opens: here (two ways), or one action of a terminal. The ids `openTarget` takes and the "Open in" menu lists. */
export type OpenId = "here" | "here-quit" | TerminalActionId;
