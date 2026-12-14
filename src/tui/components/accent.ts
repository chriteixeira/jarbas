/**
 * The Jarbas green, the one accent colour of the terminal frame: the border and title of a framed panel, the card of a question, the selected
 * mark, the wordmark, and the used part of a usage limit's bar below 80% on Claude Code's and Codex's overviews. It is the only place the value is written; `WORDMARK_COLOR` and `CARD_COLOR` are this constant under their old names.
 * Colour is never the only signal: every use has a word or a mark next to it.
 */
export const ACCENT_COLOR = "#6FA86A";

/**
 * The second accent, an amber: the divider dot after an area's number on Home. It marks structure only (the number and the label carry the meaning),
 * is never used for a border or a selection, and is not the Claude orange of the agent colours. Its four other names below are the only other uses.
 */
export const DIVIDER_COLOR = "#E5C07B";

/** The amber as a notice that asks for attention without being a failure: Home's line about a newer Jarbas, and its line naming the options an update turned on. The words carry the meaning. */
export const WARN_COLOR = DIVIDER_COLOR;

/** The used part of a usage limit's bar from 80% (and below 95%) on Claude Code's and Codex's overviews: the amber, under a name that says what it marks. The percent is written next to it. */
export const LIMIT_HIGH_COLOR = DIVIDER_COLOR;

/** The amber on a running session that works or waits for you: the `[busy]` and `[waiting]` marks of the Sessions list (`[idle]` is in the green). The word carries the meaning. */
export const RUNNING_ACTIVE_COLOR = DIVIDER_COLOR;

/** The amber on the first row of the "Open in" menu for a session that runs ("Session already running. Jump to it"). The words carry the meaning; the row keeps the menu's selection mark. */
export const JUMP_COLOR = DIVIDER_COLOR;
