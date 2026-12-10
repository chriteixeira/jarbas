/**
 * The Jarbas green, the one accent colour of the terminal frame: the border and title of a framed panel, the card of a question, the selected
 * mark, the wordmark, and the used part of a usage limit's bar below 80% on Claude Code's and Codex's overviews. It is the only place the value is written; `WORDMARK_COLOR` and `CARD_COLOR` are this constant under their old names.
 * Colour is never the only signal: every use has a word or a mark next to it.
 */
export const ACCENT_COLOR = "#6FA86A";

/**
 * The second accent, an amber: the divider dot after an area's number on Home, Home's line about a newer Jarbas (as `WARN_COLOR`), and a usage limit's bar from 80% (as `LIMIT_HIGH_COLOR`). It is never
 * used for a border or a selection, and is not the Claude orange of the agent colours. Next to it there is always a word or a number that carries the meaning.
 */
export const DIVIDER_COLOR = "#E5C07B";

/** The amber as a notice that asks for attention without being a failure: Home's line about a newer Jarbas. The words carry the meaning. */
export const WARN_COLOR = DIVIDER_COLOR;

/** The used part of a usage limit's bar from 80% (and below 95%) on Claude Code's and Codex's overviews: the amber, under a name that says what it marks. The percent is written next to it. */
export const LIMIT_HIGH_COLOR = DIVIDER_COLOR;
